import Foundation
import AppKit
import ApplicationServices
import Vision

enum JError: Error { case message(String) }
func fail(_ s: String) throws -> Never { throw JError.message(s) }
func ax(_ e: AXUIElement, _ key: String) -> CFTypeRef? {
    var value: CFTypeRef?
    return AXUIElementCopyAttributeValue(e, key as CFString, &value) == .success ? value : nil
}
func element(_ v: CFTypeRef?) -> AXUIElement? {
    guard let v, CFGetTypeID(v) == AXUIElementGetTypeID() else { return nil }
    return unsafeBitCast(v, to: AXUIElement.self)
}
func string(_ e: AXUIElement, _ name: String) -> String { ax(e, name) as? String ?? "" }
func appInfo(_ app: NSRunningApplication) -> [String: Any] {
    ["name": app.localizedName ?? "", "id": app.bundleIdentifier ?? "", "pid": Int(app.processIdentifier),
     "active": app.isActive, "hidden": app.isHidden, "regular": app.activationPolicy == .regular]
}
let sensitive = ["keychain","password","terminal","iterm","1password","bitwarden","securityagent","systempreferences","loginwindow",
                 "privacypane","authorizationhost","jarvisai","activitymonitor"]
func front(_ required: Int? = nil) throws -> NSRunningApplication {
    guard let result = NSWorkspace.shared.frontmostApplication, result.activationPolicy == .regular,
          let id = result.bundleIdentifier, !sensitive.contains(where: { id.lowercased().contains($0) })
    else { try fail("Bu pəncərədə qrafik idarəetmə məhdudlaşdırılıb.") }
    if let required, required != Int(result.processIdentifier) { try fail("Aktiv proqram dəyişdi. Əmri yenidən ver.") }
    return result
}
struct Target {
    let item: AXUIElement
    let role: String
    let label: String
}
func window(_ a: AXUIElement) -> AXUIElement? { element(ax(a,"AXFocusedWindow")) ?? element(ax(a,"AXMainWindow")) }
func targets(_ app: AXUIElement) -> [Target] {
    var queue = [AXUIElement]()
    if let root = window(app) { queue.append(root) }
    if let menu = element(ax(app,"AXMenuBar")) { queue.append(menu) }
    var out = [Target]()
    var cursor = 0
    while cursor < queue.count && cursor < 460 && out.count < 130 {
        let item = queue[cursor]
        cursor += 1
        let role = string(item,"AXRole"), sub = string(item,"AXSubrole")
        if (role + sub).lowercased().contains("secure") { continue }
        let title = [string(item,"AXTitle"),string(item,"AXDescription"),string(item,"AXPlaceholderValue")].first { !$0.isEmpty } ?? ""
        let text = role == "AXStaticText" ? string(item,"AXValue") : ""
        if !title.isEmpty || !text.isEmpty {
            out.append(Target(item:item, role:role, label:String((title.isEmpty ? text : title).prefix(240))))
        }
        if queue.count < 700, let items = ax(item,"AXChildren") as? [AXUIElement] { queue.append(contentsOf: items.prefix(160)) }
    }
    return out
}
func point(_ d: [String: Any]) throws -> CGPoint {
    guard let x=d["x"] as? Double, let y=d["y"] as? Double, x.isFinite, y.isFinite
    else { try fail("Koordinatlar yanlışdır.") }
    return CGPoint(x:x,y:y)
}
func hit(_ p: CGPoint, pid: pid_t) throws {
    var item: AXUIElement?
    guard AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(),Float(p.x),Float(p.y),&item) == .success,
          let item else { try fail("Nöqtədə pəncərə elementi tapılmadı.") }
    var owner: pid_t = 0
    AXUIElementGetPid(item,&owner)
    let role = string(item,"AXRole")+string(item,"AXSubrole")
    guard owner == pid, !role.lowercased().contains("secure") else { try fail("Nöqtə seçilmiş proqrama aid deyil və ya qorunan sahədir.") }
}
func run(_ verb: String,_ d: [String:Any]) throws -> [String:Any] {
    if verb == "resolveApp" {
        guard let id=d["id"] as? String else { try fail("Proqram identifikatoru tapılmadı.") }
        let result=NSWorkspace.shared.urlForApplication(withBundleIdentifier:id)
        return ["path":result?.path ?? ""]
    }
    if verb == "apps" { return ["apps":NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular }.map(appInfo)] }
    if verb == "front" {
        guard let current=NSWorkspace.shared.frontmostApplication else { try fail("Aktiv proqram tapılmadı.") }
        return appInfo(current)
    }
    if verb == "ocr" {
        guard let path=d["path"] as? String else { try fail("Görüntü tapılmadı.") }
        let req=VNRecognizeTextRequest()
        req.recognitionLevel = .fast
        req.usesLanguageCorrection = true
        let handler=VNImageRequestHandler(url: URL(fileURLWithPath:path),options:[:])
        try handler.perform([req])
        return ["text":String((req.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator:"\n").prefix(12000))]
    }
    if verb == "lock" {
        guard AXIsProcessTrusted(),
              let a=CGEvent(keyboardEventSource:nil,virtualKey:12,keyDown:true),
              let b=CGEvent(keyboardEventSource:nil,virtualKey:12,keyDown:false)
        else { try fail("Kilid qısayolu üçün Accessibility icazəsi lazımdır.") }
        a.flags=[.maskCommand,.maskControl]; b.flags=a.flags
        a.post(tap:.cghidEventTap); b.post(tap:.cghidEventTap)
        return ["requested":"lock","verified":false]
    }
    if verb == "activate" || verb == "terminate" {
        guard let pid=d["pid"] as? Int, pid > 0, pid <= Int(Int32.max),
              let current=NSRunningApplication(processIdentifier:pid_t(pid)), current.activationPolicy == .regular,
              current.bundleIdentifier == d["id"] as? String, current.bundleIdentifier != "com.serxan.jarvisai"
        else { try fail("Proqramın identifikasiyası dəyişdi.") }
        if verb == "activate" {
            _ = current.activate(options: [.activateIgnoringOtherApps])
            for _ in 0..<25 {
                if NSWorkspace.shared.frontmostApplication?.processIdentifier == current.processIdentifier { return ["active":true] }
                Thread.sleep(forTimeInterval:0.06)
            }
            try fail("İcazədən sonra həmin pəncərə yenidən aktivləşmədi.")
        }
        let force=d["force"] as? Bool ?? false
        guard force ? current.forceTerminate() : current.terminate() else { try fail("Proqram bağlanma sorğusunu qəbul etmədi.") }
        for _ in 0..<35 { if current.isTerminated { return ["closed":true] }; Thread.sleep(forTimeInterval:0.08) }
        try fail("Proqram hələ açıqdır. Saxlanmamış sənəd və ya təsdiq pəncərəsi ola bilər.")
    }
    guard AXIsProcessTrusted() else { try fail("JARVIS üçün macOS Accessibility icazəsi lazımdır.") }
    let current=try front(d["pid"] as? Int)
    let tree=AXUIElementCreateApplication(current.processIdentifier)
    AXUIElementSetMessagingTimeout(tree,0.75)
    if verb == "inspect" {
        var entries=targets(tree).map { ["role":$0.role,"label":$0.label] }
        if let active=element(ax(tree,"AXFocusedUIElement")), string(active,"AXSubrole").lowercased().contains("secure") {
            entries.append(["role":"AXSecure","label":""])
        }
        return ["app":appInfo(current),"window":window(tree).map { string($0,"AXTitle") } ?? "", "items":entries]
    }
    if verb == "press" {
        let label=d["label"] as? String ?? ""
        let matches=targets(tree).filter { $0.label.localizedCaseInsensitiveCompare(label) == .orderedSame && ["AXButton","AXMenuItem","AXMenuBarItem","AXCheckBox","AXRadioButton","AXPopUpButton","AXLink","AXDisclosureTriangle"].contains($0.role) }
        guard matches.count == 1, let result=matches.first else { try fail("Bu adda bir konkret düymə və ya menyu elementi tapılmadı.") }
        guard AXUIElementPerformAction(result.item,kAXPressAction as CFString) == .success
        else { try fail("Element klik əməliyyatını dəstəkləmir.") }
        return ["performed":true,"label":result.label]
    }
    if verb == "type" {
        guard let target=element(ax(tree,"AXFocusedUIElement")), let text=d["text"] as? String
        else { try fail("Aktiv mətn sahəsi tapılmadı.") }
        let role=string(target,"AXRole"), sub=string(target,"AXSubrole")
        guard ["AXTextField","AXTextArea","AXComboBox"].contains(role), !(role+sub).lowercased().contains("secure"),
              !string(target,"AXTitle").lowercased().contains("password")
        else { try fail("Aktiv sahə qorunur və ya redaktə edilmir.") }
        let selected="AXSelectedText" as CFString
        var settable: DarwinBoolean = false
        guard AXUIElementIsAttributeSettable(target,selected,&settable) == .success, settable.boolValue,
              AXUIElementSetAttributeValue(target,selected,text as CFTypeRef) == .success
        else { try fail("Sahə seçilmiş mətnə yazma əməliyyatını dəstəkləmir.") }
        return ["inserted":text.count]
    }
    if verb == "move" || verb == "click" {
        let p=try point(d)
        try hit(p,pid:current.processIdentifier)
        if verb == "move" {
            guard CGWarpMouseCursorPosition(p) == .success else { try fail("Kursor hərəkət etmədi.") }
        } else {
            guard let down=CGEvent(mouseEventSource:nil,mouseType:.leftMouseDown,mouseCursorPosition:p,mouseButton:.left),
                  let up=CGEvent(mouseEventSource:nil,mouseType:.leftMouseUp,mouseCursorPosition:p,mouseButton:.left)
            else { try fail("Siçan hadisəsi yarana bilmədi.") }
            down.post(tap:.cghidEventTap); up.post(tap:.cghidEventTap)
        }
        return ["performed":true]
    }
    if verb == "scroll" {
        let n=d["amount"] as? Int ?? 5
        guard let event=CGEvent(scrollWheelEvent2Source:nil,units:.line,wheelCount:1,wheel1:Int32(max(-40,min(40,n))),wheel2:0,wheel3:0)
        else { try fail("Sürüşdürmə hadisəsi yarana bilmədi.") }
        event.post(tap:.cghidEventTap)
        return ["performed":true]
    }
    if verb == "key" {
        let keys:[String:CGKeyCode] = ["nextWindow":50,"newTab":17,"closeTab":13,"back":33,"forward":30,"find":3,
                                       "copy":8,"undo":6,"escape":53,"dismiss":53]
        let action=d["key"] as? String ?? ""
        guard let code=keys[action], let a=CGEvent(keyboardEventSource:nil,virtualKey:code,keyDown:true),
              let b=CGEvent(keyboardEventSource:nil,virtualKey:code,keyDown:false) else { try fail("Qısayol icazəli deyil.") }
        if !["escape","dismiss"].contains(action) { a.flags = .maskCommand; b.flags = .maskCommand }
        a.post(tap:.cghidEventTap); b.post(tap:.cghidEventTap)
        return ["performed":true]
    }
    try fail("Naməlum yerli əməliyyat.")
}
do {
    let args=CommandLine.arguments
    guard args.count == 3, let data=args[2].data(using:.utf8),
          let payload=try JSONSerialization.jsonObject(with:data) as? [String:Any] else { try fail("Parametr yanlışdır.") }
    let result=try run(args[1],payload)
    let json=try JSONSerialization.data(withJSONObject: result)
    FileHandle.standardOutput.write(json)
} catch {
    let text: String
    if case JError.message(let detail) = error { text=detail } else { text="Yerli macOS əməliyyatı alınmadı." }
    if let json=try? JSONSerialization.data(withJSONObject:["error":text]) { FileHandle.standardOutput.write(json) }
}
