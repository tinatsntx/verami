import XCTest

@MainActor
final class VeramiUITests: XCTestCase {
    override func setUpWithError() throws { continueAfterFailure = false }
    private func launchPreview(_ arguments: [String] = []) -> XCUIApplication {
        let app = XCUIApplication(); app.launchArguments = ["--preview"] + arguments; app.launch()
        XCTAssertTrue(app.tabBars.buttons["Today"].waitForExistence(timeout: 15)); return app
    }
    private func reveal(_ element: XCUIElement, in app: XCUIApplication) {
        for _ in 0..<12 {
            let top = app.navigationBars.firstMatch.frame.maxY + 12
            let bottom = app.tabBars.firstMatch.exists ? app.tabBars.firstMatch.frame.minY - 12 : app.frame.maxY - 40
            if element.exists && element.isHittable && element.frame.minY >= top && element.frame.maxY <= bottom { return }
            let upward = !element.exists || element.frame.midY > bottom
            let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: upward ? 0.65 : 0.4))
            let finish = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: upward ? 0.4 : 0.65))
            start.press(forDuration: 0.05, thenDragTo: finish)
        }
        XCTAssertTrue(element.isHittable, "Expected the control to be visible before tapping it")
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
        reveal(app.buttons["openPrivacy"], in: app); app.buttons["openPrivacy"].tap(); app.buttons["requestExport"].tap()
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
        reveal(app.buttons["openReflections"], in: app); app.buttons["openReflections"].tap(); app.swipeUp(); app.buttons["beginReflections"].tap()
        XCTAssertTrue(app.staticTexts["reflectionQuestion"].waitForExistence(timeout: 5))
        app.buttons["reflectionChoice3"].tap(); app.swipeUp(); app.buttons["continueReflection"].tap()
        XCTAssertTrue(app.staticTexts["Thank you for sharing."].waitForExistence(timeout: 5)); capture("Reflections")
        app.navigationBars.buttons.element(boundBy: 0).tap(); app.swipeUp(); reveal(app.buttons["openPrivacy"], in: app); app.buttons["openPrivacy"].tap(); app.swipeUp()
        app.buttons["deleteAccount"].tap()
        let field = app.textFields["deleteConfirmation"]; XCTAssertTrue(field.waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Request account deletion"].isEnabled)
        field.tap(); field.typeText("DELETE"); app.swipeUp()
        app.buttons["Request account deletion"].tap(); app.buttons["Request deletion"].tap()
        XCTAssertTrue(app.staticTexts["previewDeletionResult"].waitForExistence(timeout: 5)); capture("Deletion confirmation")
    }

    func testDateProposalRequiresReviewAndCanBeCancelled() {
        let app = launchPreview(); app.tabBars.buttons["Connections"].tap()
        app.buttons["connection-preview-jamie"].tap()
        for _ in 0..<4 { if app.buttons["openDatePlan"].isHittable { break }; app.swipeUp() }
        app.buttons["openDatePlan"].tap()
        XCTAssertTrue(app.buttons["suggestDate"].waitForExistence(timeout: 5)); app.buttons["suggestDate"].tap()
        let activity = app.textViews["dateActivity"].exists ? app.textViews["dateActivity"] : app.textFields["dateActivity"]
        XCTAssertTrue(activity.waitForExistence(timeout: 5)); activity.tap(); activity.typeText("Coffee and a bookstore")
        let venue = app.textViews["dateVenue"].exists ? app.textViews["dateVenue"] : app.textFields["dateVenue"]
        venue.tap(); venue.typeText("A public bookshop in Austin")
        app.swipeUp(); capture("Date proposal")
        app.buttons["shareDateProposal"].tap()
        XCTAssertTrue(app.staticTexts["Coffee and a bookstore"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["You’ve said yes. Waiting for your connection to review."].exists)
        capture("Shared date plan")
        for _ in 0..<3 { if app.buttons["More options"].isHittable { break }; app.swipeUp() }
        app.buttons["More options"].tap(); app.buttons["Cancel this plan"].tap(); app.buttons["Cancel date plan"].tap()
        XCTAssertTrue(app.staticTexts["Plan cancelled"].waitForExistence(timeout: 5)); capture("Cancelled date plan")
    }

    func testPreferencesSaveAndDiscardInPreview() {
        let app = launchPreview(); app.tabBars.buttons["You"].tap()
        reveal(app.buttons["openPreferences"], in: app); app.buttons["openPreferences"].tap()
        let city = app.textFields["preference_city"]
        reveal(city, in: app); city.tap()
        city.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: (city.value as? String ?? "").count) + "Dallas")
        app.buttons["savePreferences"].tap()
        XCTAssertTrue(app.staticTexts["preferencesNotice"].waitForExistence(timeout: 5) || app.otherElements["preferencesNotice"].waitForExistence(timeout: 5))
        capture("Preferences saved")
        reveal(city, in: app); city.tap(); city.typeText(" changed")
        app.navigationBars.buttons["Cancel"].tap(); app.buttons["Discard changes"].tap()
        reveal(app.buttons["openPreferences"], in: app); app.buttons["openPreferences"].tap()
        reveal(app.textFields["preference_city"], in: app)
        XCTAssertEqual(app.textFields["preference_city"].value as? String, "Dallas")
    }
    func testCommunicationsAndMembershipInPreview() {
        let app = launchPreview(); app.tabBars.buttons["You"].tap()
        reveal(app.buttons["openCommunications"], in: app); app.buttons["openCommunications"].tap()
        reveal(app.switches["launchEmails"], in: app); app.switches["launchEmails"].tap()
        reveal(app.buttons["saveEmailPreferences"], in: app); app.buttons["saveEmailPreferences"].tap()
        XCTAssertTrue(app.staticTexts["emailSaveResult"].waitForExistence(timeout: 5)); capture("Communication settings")
        reveal(app.buttons["unsubscribeAllEmails"], in: app); app.buttons["unsubscribeAllEmails"].tap()
        XCTAssertTrue(app.staticTexts["emailSaveResult"].label.contains("Unsubscribed"))
        app.navigationBars.buttons.element(boundBy: 0).tap()
        reveal(app.buttons["openMembership"], in: app); app.buttons["openMembership"].tap()
        XCTAssertTrue(app.staticTexts["Founding member"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.links["Manage in PayPal"].exists); capture("Membership")
    }
    func testOnboardingConsentAndResumeInPreview() {
        let app = launchPreview(); app.tabBars.buttons["You"].tap(); app.swipeUp()
        reveal(app.buttons["openOnboarding"], in: app)
        app.buttons["openOnboarding"].tap()
        capture("Onboarding opened")
        XCTAssertTrue(app.buttons["onboardingContinue"].waitForExistence(timeout: 5))
        app.buttons["onboardingContinue"].tap()
        XCTAssertTrue(app.staticTexts["errorNotice"].exists || app.otherElements["errorNotice"].exists)
        app.switches["I consent to phone verification messages"].tap()
        app.buttons["onboardingContinue"].tap()
        XCTAssertTrue(app.textFields["intakeName"].waitForExistence(timeout: 5) || app.textViews["intakeName"].waitForExistence(timeout: 5))
        app.navigationBars.buttons.element(boundBy: 0).tap()
        reveal(app.buttons["openOnboarding"], in: app)
        app.buttons["openOnboarding"].tap()
        XCTAssertTrue(app.textFields["intakeName"].waitForExistence(timeout: 5) || app.textViews["intakeName"].waitForExistence(timeout: 5))
        capture("Onboarding")
    }

}
