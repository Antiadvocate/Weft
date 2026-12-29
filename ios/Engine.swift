import Foundation
import JavaScriptCore

typealias Fields = [String: Any]

// The web view and JSCore share one file per save. All access is ordered on
// Engine.queue. A completed write has already atomically replaced the old file.
enum Saves {
    static func access(_ op: String, _ key: String, _ data: String = "") -> String {
        do {
            let fm = FileManager.default
            let root = try fm.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                  appropriateFor: nil, create: true).appendingPathComponent("saves")
            try fm.createDirectory(at: root, withIntermediateDirectories: true)
            if op == "list" {
                let ids = try fm.contentsOfDirectory(atPath: root.path)
                    .filter { $0.hasPrefix("save_") && !$0.contains("::") }
                return String(decoding: try JSONEncoder().encode(ids), as: UTF8.self)
            }
            guard key.range(of: #"^save_[a-zA-Z0-9_]+(?:::(backup|recovery|journal|pictures))?$"#,
                            options: .regularExpression) != nil else { return "!Invalid save identifier" }
            let file = root.appendingPathComponent(key)
            switch op {
            case "put":
                try Data(data.utf8).write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            case "get":
                if fm.fileExists(atPath: file.path) { return try String(contentsOf: file, encoding: .utf8) }
            case "delete":
                if fm.fileExists(atPath: file.path) { try fm.removeItem(at: file) }
            default: return "!Unknown operation"
            }
            return ""
        } catch { return "!" + error.localizedDescription }
    }
}

final class Engine {
    static let queue = DispatchQueue(label: "weft.turn", qos: .userInitiated)
    private var context: JSContext?
    private var calls: [Int: Task<Void, Never>] = [:]
    private let emit: (String, Any) -> Void
    private let complete: (Fields) -> Void
    init(emit: @escaping (String, Any) -> Void, complete: @escaping (Fields) -> Void) {
        self.emit = emit
        self.complete = complete
    }

    func run(_ input: Fields) {
        Self.queue.async { self.start(input) }
    }

    func cancel(expired: Bool) {
        Self.queue.async {
            if expired {
                self.finish(["kind":"error","message":"Background time ended. Reopen this chronicle to recover."])
            } else {
                self.call("stopTurn", [])
            }
        }
    }

    private func finish(_ result: Fields) {
        guard context != nil else { return }
        for task in calls.values { task.cancel() }
        calls.removeAll()
        context = nil
        DispatchQueue.main.async { self.complete(result) }
    }

    private func call(_ name: String, _ args: [Any]) {
        _ = context?.objectForKeyedSubscript(name)?.call(withArguments: args)
    }

    private func start(_ input: Fields) {
        guard let js = JSContext() else {
            DispatchQueue.main.async { self.complete(["kind":"error","message":"Could not start the engine"]) }
            return
        }
        context = js
        js.exceptionHandler = { [weak self] _, error in
            self?.finish(["kind":"error","message":error?.toString() ?? "Engine error"])
        }
        let disk: @convention(block) (String, String, String) -> String = { Saves.access($0,$1,$2) }
        let send: @convention(block) (String, JSValue) -> Void = { [weak self] name, value in
            guard let value = value.toObject() else { return }
            DispatchQueue.main.async { self?.emit(name, value) }
        }
        let done: @convention(block) (Fields) -> Void = { [weak self] result in self?.finish(result) }
        let timer: @convention(block) (Int, Int) -> Void = { [weak self] id, ms in
            Self.queue.asyncAfter(deadline: .now() + .milliseconds(ms)) { self?.call("fireTimer",[id]) }
        }
        let request: @convention(block) (Int, String, [String:String], String) -> Void = { [weak self] id, url, headers, body in
            self?.request(id, url, headers, body)
        }
        let abort: @convention(block) (Int) -> Void = { [weak self] id in self?.calls[id]?.cancel() }
        js.setObject(disk, forKeyedSubscript:"weftDisk" as NSString)
        js.setObject(send, forKeyedSubscript:"weftEmit" as NSString)
        js.setObject(done, forKeyedSubscript:"weftFinish" as NSString)
        js.setObject(timer, forKeyedSubscript:"weftTimer" as NSString)
        js.setObject(request, forKeyedSubscript:"weftRequest" as NSString)
        js.setObject(abort, forKeyedSubscript:"weftCancel" as NSString)
        do {
            let source = try String(contentsOf: Bundle.main.url(forResource:"engine",withExtension:"js")!, encoding:.utf8)
            js.evaluateScript(source)
            call("startTurn", [input])
        } catch { finish(["kind":"error","message":error.localizedDescription]) }
    }

    private func deliver(_ id: Int, _ type: String, _ data: String) {
        Self.queue.async {
            if type == "error" || type == "end" { self.calls[id] = nil }
            self.call("receive", [id, type, data])
        }
    }

    private func request(_ id: Int, _ address: String, _ headers: [String:String], _ body: String) {
        guard let url = URL(string: address), ["https","http"].contains(url.scheme) else {
            deliver(id, "error", "Invalid model URL")
            return
        }
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 300)
        req.httpMethod = "POST"
        req.httpBody = Data(body.utf8)
        req.allHTTPHeaderFields = headers
        calls[id] = Task { [weak self] in
            do {
                let (bytes, response) = try await URLSession.shared.bytes(for: req)
                guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
                self?.deliver(id, "status", String(http.statusCode))
                for try await line in bytes.lines {
                    try Task.checkCancellation()
                    self?.deliver(id, "chunk", line + "\n")
                }
                self?.deliver(id, "end", "")
            } catch { self?.deliver(id, "error", error.localizedDescription) }
        }
    }
}
