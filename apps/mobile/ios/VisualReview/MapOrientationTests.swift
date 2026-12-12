import XCTest
import UIKit

@MainActor
final class MapOrientationTests: XCTestCase {
    func testPortrait() {
        review(landscape: false)
    }

    func testLandscape() {
        review(landscape: true)
    }

    private func review(landscape: Bool) {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = landscape ? .landscapeLeft : .portrait
        let app = XCUIApplication(bundleIdentifier: "com.eojgroup.claritas")
        app.launchArguments = landscape
            ? ["-qa-map-snapshot", "-qa-country-snapshot", "-qa-landscape"]
            : ["-qa-map-snapshot"]
        app.launch()
        let window = app.windows.firstMatch
        XCTAssertTrue(window.waitForExistence(timeout: 90))
        XCTAssertEqual(window.frame.width > window.frame.height, landscape, "The app must use the requested physical orientation")
        if landscape {
            let leader = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Example leader")).firstMatch
            XCTAssertTrue(leader.waitForExistence(timeout: 30), "Country leadership must be visible without expanding reference context")
        }
        let screenshot = app.screenshot()
        XCTAssertEqual(screenshot.image.size.width > screenshot.image.size.height, landscape)
        let attachment = XCTAttachment(screenshot: screenshot)
        attachment.lifetime = .keepAlways
        add(attachment)
        app.terminate()
    }
}
