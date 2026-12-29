import UIKit
import BackgroundTasks
import UserNotifications
import WebKit

@main
final class App: UIResponder, UIApplicationDelegate, WKScriptMessageHandlerWithReply, WKNavigationDelegate, WKUIDelegate {
    var window: UIWindow?
    private var web: WKWebView!
    private let root = UIViewController()
    private let taskID = "io.github.antiadvocate.weft.turn"
    private var registered = false
    private var extended: BGTask?
    private var grace: UIBackgroundTaskIdentifier = .invalid
    private var engine: Engine?
    private var activeID = ""
    private var token = ""
    private var replies: [(Any?, String?) -> Void] = []
    private var active = false
    private var reload = false
    private var liveText = ""

    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        if #available(iOS 26.0, *) {
            registered = BGTaskScheduler.shared.register(forTaskWithIdentifier: taskID, using: .main) { [weak self] task in
                guard let self, self.engine != nil, let job = task as? BGContinuedProcessingTask else {
                    task.setTaskCompleted(success:false)
                    return
                }
                self.extended = job
                job.progress.totalUnitCount = 100
                job.progress.completedUnitCount = 1
                job.expirationHandler = { [weak self, weak job] in
                    DispatchQueue.main.async {
                        guard let self, let job, self.extended === job else { return }
                        self.engine?.cancel(expired:true)
                    }
                }
                self.endGrace()
            }
        }
        let config = WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(self, contentWorld:.page, name:"weft")
        web = WKWebView(frame:.zero, configuration:config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.scrollView.contentInsetAdjustmentBehavior = .never
        root.view = web
        let window = UIWindow(frame:UIScreen.main.bounds)
        window.rootViewController = root
        window.makeKeyAndVisible()
        self.window = window
        loadPage()
        return true
    }

    private func loadPage() {
        let file = Bundle.main.url(forResource:"index", withExtension:"html", subdirectory:"www")!
        web.loadFileURL(file, allowingReadAccessTo:file.deletingLastPathComponent())
        reload = false
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url?.isFileURL == true ? .allow : .cancel)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        reload = true
        if active { loadPage() }
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        active = true
        if reload { loadPage() }
        if !liveText.isEmpty { event("delta", liveText); liveText = "" }
    }

    func applicationWillResignActive(_ application: UIApplication) { active = false }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler reply: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.isFileURL == true,
              let input = message.body as? Fields, let op = input["op"] as? String else {
            reply(nil,"Invalid request")
            return
        }
        switch op {
        case "run":
            guard let id = input["id"] as? String, let token = input["token"] as? String else { reply(nil,"Invalid turn"); return }
            let resume = input["resume"] as? Bool == true
            if engine != nil {
                if resume && id == activeID { replies.append(reply) }
                else { reply(nil,"Another turn is already running") }
                return
            }
            if resume && Saves.access("get",id+"::journal").isEmpty { reply(["kind":"none"],nil); return }
            replies = [reply]
            activeID = id
            self.token = token
            engine = Engine(emit: { [weak self] in self?.event($0,$1) },
                            complete: { [weak self] in self?.finish($0) })
            begin(resume)
            engine?.run(input)
        case "cancel":
            if token == input["token"] as? String { engine?.cancel(expired:false) }
            reply(true,nil)
        case "notifications":
            UIApplication.shared.open(URL(string:UIApplication.openNotificationSettingsURLString)!)
            reply(true,nil)
        case "export":
            do {
                guard let content = input["json"] as? String else { reply(nil,"Missing data"); return }
                let name = (input["filename"] as? String ?? "Weft.weaver.json").replacingOccurrences(of:"/",with:"-")
                let file = FileManager.default.temporaryDirectory.appendingPathComponent(name)
                try Data(content.utf8).write(to:file, options:[.atomic,.completeFileProtection])
                let sheet = UIActivityViewController(activityItems:[file], applicationActivities:nil)
                sheet.popoverPresentationController?.sourceView = web
                sheet.completionWithItemsHandler = { _,_,_,_ in try? FileManager.default.removeItem(at:file) }
                root.present(sheet,animated:true)
                reply(true,nil)
            } catch { reply(nil,error.localizedDescription) }
        default:
            let key = input["key"] as? String ?? ""
            if engine != nil && (op == "put" || op == "delete") && !key.hasSuffix("::pictures") && key.components(separatedBy:"::").first == activeID {
                reply(nil,"Wait for the current turn to finish recording")
                return
            }
            let data = input["data"] as? String ?? ""
            Engine.queue.async {
                let result = Saves.access(op,key,data)
                DispatchQueue.main.async {
                    if result.hasPrefix("!") { reply(nil,String(result.dropFirst())) }
                    else { reply(result,nil) }
                }
            }
        }
    }

    private func begin(_ resume: Bool) {
        grace = UIApplication.shared.beginBackgroundTask(withName:"Save Weft turn") { [weak self] in
            guard let self else { return }
            if self.extended == nil { self.engine?.cancel(expired:true) }
            self.endGrace()
        }
        if !resume {
            UNUserNotificationCenter.current().requestAuthorization(options:[.alert,.sound]) { _,_ in }
        }
        if #available(iOS 26.0, *), registered, !resume {
            let request = BGContinuedProcessingTaskRequest(identifier:taskID, title:"Weft", subtitle:"Starting your turn")
            request.strategy = .fail
            // If iOS refuses extra runtime, keep the normal foreground / short grace path.
            do { try BGTaskScheduler.shared.submit(request) }
            catch { event("meta",["shifts":["iOS limited background time. Keep Weft open for this turn."]]) }
        }
    }

    private func endGrace() {
        if grace != .invalid {
            UIApplication.shared.endBackgroundTask(grace)
            grace = .invalid
        }
    }

    private func event(_ name: String, _ value: Any) {
        if #available(iOS 26.0, *), name == "phase", let phase = value as? String,
           let job = extended as? BGContinuedProcessingTask {
            let steps: [String:(Int64,String)] = [
                "reading":(3,"Reading your action"), "undertow":(8,"Checking the cast"),
                "pressure":(14,"Updating the world"), "narrator":(22,"Writing your scene"),
                "simulator":(55,"Recording changes"), "apply":(82,"Applying changes"),
                "reflection":(90,"Updating memories")]
            if let (step,label) = steps[phase] {
                job.progress.completedUnitCount = max(step, job.progress.completedUnitCount)
                job.updateTitle("Weft",subtitle:label)
            }
        }
        if !active {
            if name == "delta" { liveText += value as? String ?? "" }
            if name == "meta", (value as? Fields)?["restream"] as? Bool == true { liveText = "" }
            return
        }
        web.callAsyncJavaScript("window.weftEvent?.(token, name, value)",
                              arguments:["token":token,"name":name,"value":value], in:nil, in:.page, completionHandler:nil)
    }

    private func finish(_ result: Fields) {
        let kind = result["kind"] as? String
        let done = kind == "completed"
        engine = nil
        liveText = ""
        if #available(iOS 26.0, *), done, let task = extended as? BGContinuedProcessingTask {
            task.progress.completedUnitCount = 100
        }
        if !active && (done || kind == "error") {
            let note = UNMutableNotificationContent()
            note.title = "Weft"
            note.body = done ? "Your turn is saved and ready to read." : "Turn interrupted. Open Weft to check your chronicle."
            note.sound = .default
            UNUserNotificationCenter.current().add(UNNotificationRequest(identifier:token,content:note,trigger:nil))
        }
        for reply in replies { reply(result,nil) }
        replies.removeAll()
        if extended == nil && registered { BGTaskScheduler.shared.cancel(taskRequestWithIdentifier:taskID) }
        extended?.setTaskCompleted(success:done)
        extended = nil
        endGrace()
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title:"Weft",message:message,preferredStyle:.alert)
        alert.addAction(UIAlertAction(title:"OK",style:.default) { _ in completionHandler() })
        root.present(alert,animated:true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title:"Weft",message:message,preferredStyle:.alert)
        alert.addAction(UIAlertAction(title:"Cancel",style:.cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title:"OK",style:.default) { _ in completionHandler(true) })
        root.present(alert,animated:true)
    }
}
