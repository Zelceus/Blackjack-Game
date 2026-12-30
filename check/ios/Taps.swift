import XCTest

/// Taps through the real app in the iPhone simulator, up to the phone's own photo picker and back.
final class Taps: XCTestCase {
    let app = XCUIApplication()
    var n = 0

    func snap(_ name: String) {
        n += 1
        let shot = XCUIScreen.main.screenshot()
        let file = String(format: "/tmp/taps/i%02d-%@.png", n, name)
        do { try shot.pngRepresentation.write(to: URL(fileURLWithPath: file)) } catch { print("could not save", error) }
    }

    func tapAt(_ x: CGFloat, _ y: CGFloat) {
        app.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(CGVector(dx: x, dy: y)).tap()
    }

    func look(_ name: String, _ wait: TimeInterval = 20) -> XCUIElement? {
        let match = NSPredicate(format: "label BEGINSWITH %@", name)
        let end = Date().addingTimeInterval(wait)
        repeat {
            for x in app.descendants(matching: .any).matching(match).allElementsBoundByIndex where x.frame.width > 1 && x.frame.minX >= 0 { return x }
            usleep(400_000)
        } while Date() < end
        return nil
    }

    /// Web pages say "not hittable" about things that can be tapped perfectly well, so tap where they are.
    func press(_ name: String, _ wait: TimeInterval = 20) {
        guard let x = look(name, wait) else { snap("missing"); print("MISSING", name, app.debugDescription.prefix(7000)); XCTFail("no \(name)"); return }
        tapAt(x.frame.midX, x.frame.midY)
    }

    func testIcon() throws {
        continueAfterFailure = false
        try? FileManager.default.createDirectory(atPath: "/tmp/taps", withIntermediateDirectories: true)
        XCUIDevice.shared.orientation = .landscapeLeft
        app.launch()
        XCTAssertNotNil(look("Player icon", 60)); sleep(4)
        press("Player icon"); sleep(2)
        for round in 1...2 {
            press(round == 1 ? "Choose a picture" : "Choose another")
            sleep(3); snap("menu\(round)")
            print("MENU", app.debugDescription.prefix(5000))
            press("Photo Library", 10)
            sleep(8); snap("picker\(round)")
            XCTAssertEqual(app.state, .runningForeground)
            print("PICKER", app.debugDescription.prefix(6000))
            let photos = app.images.matching(NSPredicate(format: "label BEGINSWITH[c] 'photo'")).allElementsBoundByIndex.filter { $0.frame.width > 40 && $0.frame.minY > 40 }
            print("photos to choose from:", photos.count)
            if photos.count >= round { let f = photos[round - 1].frame; tapAt(f.midX, f.midY) } else { tapAt(app.frame.width * 0.3, app.frame.height * 0.7) }
            sleep(4); snap("chosen\(round)")
if look("Use this picture", 4) == nil { tapAt(app.frame.width * 0.932, app.frame.height * 0.115); sleep(4) } // the blue check mark
            press("Use this picture", 15)
            sleep(1); snap("saved\(round)")
        }
        press("Done"); sleep(1)
        press("Single player"); sleep(1)
        press("Start"); sleep(6); snap("cut")
        press("Cut"); sleep(7); snap("bet")
        press("Add $25"); sleep(1); press("Deal"); sleep(8); snap("deal")
        app.terminate(); app.launch(); sleep(4)
        press("Multiplayer"); sleep(2); snap("multi")
        XCTAssertEqual(app.state, .runningForeground)
        print("IPHONE OK")
    }
}
