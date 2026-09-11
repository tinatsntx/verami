import XCTest

@MainActor
final class VeramiUITests: XCTestCase {
    override func setUpWithError() throws { continueAfterFailure = false }
    private func launchPreview(_ arguments: [String] = []) -> XCUIApplication {
        let app = XCUIApplication(); app.launchArguments = ["--preview"] + arguments; app.launch()
        XCTAssertTrue(app.tabBars.buttons["Today"].waitForExistence(timeout: 15)); return app
    }
    private func capture(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); attachment.name = name; attachment.lifetime = .keepAlways; add(attachment)
    }
    func testPreviewNavigationAndVeraConversation() {
        let app = launchPreview(); capture("Today")
        app.tabBars.buttons["Connections"].tap(); XCTAssertTrue(app.navigationBars["Connections"].exists); capture("Connections")
        app.tabBars.buttons["Vera"].tap()
        let input = app.textViews["messageInput"].firstMatch.exists ? app.textViews["messageInput"].firstMatch : app.textFields["messageInput"].firstMatch
        XCTAssertTrue(input.waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["sendMessage"].isEnabled)
        input.tap(); input.typeText("A quiet coffee date, please.")
        app.buttons["sendMessage"].tap()
        XCTAssertTrue(app.staticTexts["A quiet coffee date, please."].waitForExistence(timeout: 5)); capture("Vera")
        app.tabBars.buttons["You"].tap(); XCTAssertTrue(app.buttons["editProfile"].waitForExistence(timeout: 5)); capture("You")
    }
    func testProfileEditingAndPreviewExit() {
        let app = launchPreview(); app.tabBars.buttons["You"].tap(); app.buttons["editProfile"].tap()
        let name = app.textFields["displayName"]; XCTAssertTrue(name.waitForExistence(timeout: 5)); name.tap()
        let current = name.value as? String ?? ""; name.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: current.count) + "Taylor")
        app.buttons["saveProfile"].tap()
        XCTAssertTrue(app.staticTexts["Taylor"].waitForExistence(timeout: 5))
        app.buttons["exitPreview"].tap()
        app.swipeUp(); XCTAssertTrue(app.buttons["getStarted"].waitForExistence(timeout: 5)); capture("Welcome")
    }
    func testPrivacyExportDoesNotSendRealRequestInPreview() {
        let app = launchPreview(); app.tabBars.buttons["You"].tap(); app.swipeUp()
        app.buttons["openPrivacy"].tap(); app.buttons["requestExport"].tap()
        XCTAssertTrue(app.staticTexts["exportConfirmation"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["exportConfirmation"].label.contains("No request was sent")); capture("Privacy")
    }
    func testLargeTextDarkModeCanNavigate() {
        let app = launchPreview(["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL", "--test-dark"])
        app.swipeUp(); capture("Large type dark")
        app.tabBars.buttons["You"].tap(); XCTAssertTrue(app.buttons["editProfile"].waitForExistence(timeout: 5))
    }
    func testRelationshipReflectionAndDeletionConfirmation() {
        let app = launchPreview(); app.tabBars.buttons["You"].tap(); app.swipeUp()
        app.buttons["openReflections"].tap(); app.swipeUp(); app.buttons["beginReflections"].tap()
        XCTAssertTrue(app.staticTexts["reflectionQuestion"].waitForExistence(timeout: 5))
        app.buttons["reflectionChoice3"].tap(); app.swipeUp(); app.buttons["continueReflection"].tap()
        XCTAssertTrue(app.staticTexts["Thank you for sharing."].waitForExistence(timeout: 5)); capture("Reflections")
        app.navigationBars.buttons.element(boundBy: 0).tap(); app.swipeUp(); app.buttons["openPrivacy"].tap(); app.swipeUp()
        app.buttons["deleteAccount"].tap()
        let field = app.textFields["deleteConfirmation"]; XCTAssertTrue(field.waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Request account deletion"].isEnabled)
        field.tap(); field.typeText("DELETE"); app.swipeUp()
        app.buttons["Request account deletion"].tap(); app.buttons["Request deletion"].tap()
        XCTAssertTrue(app.staticTexts["previewDeletionResult"].waitForExistence(timeout: 5)); capture("Deletion confirmation")
    }

    func testOnboardingConsentAndResumeInPreview() {
        let app = launchPreview(); app.tabBars.buttons["You"].tap(); app.swipeUp()
        app.buttons["openOnboarding"].tap()
        capture("Onboarding opened")
        XCTAssertTrue(app.buttons["onboardingContinue"].waitForExistence(timeout: 5))
        app.buttons["onboardingContinue"].tap()
        XCTAssertTrue(app.staticTexts["errorNotice"].exists || app.otherElements["errorNotice"].exists)
        app.switches["I consent to phone verification messages"].tap()
        app.buttons["onboardingContinue"].tap()
        XCTAssertTrue(app.textFields["intakeName"].waitForExistence(timeout: 5) || app.textViews["intakeName"].waitForExistence(timeout: 5))
        app.navigationBars.buttons.element(boundBy: 0).tap()
        app.buttons["openOnboarding"].tap()
        XCTAssertTrue(app.textFields["intakeName"].waitForExistence(timeout: 5) || app.textViews["intakeName"].waitForExistence(timeout: 5))
        capture("Onboarding")
    }

}
