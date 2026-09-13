import XCTest
@testable import Verami

final class MemberPreferencesTests: XCTestCase {
    func testChangesPreserveUneditedFieldsAndConsentWithdrawalClearsAnswers() {
        var original = MemberPreferences.preview
        original.settings["politicalLeaning"] = .string("other")
        var edited = original; edited.settings["city"] = .string("Dallas")
        XCTAssertEqual(edited.changes(from: original), ["city": .string("Dallas")])
        edited.withdrawPoliticalConsent()
        XCTAssertEqual(edited.settings["politicalLeaning"], .null)
        XCTAssertEqual(original.settings["politicalLeaning"], .string("other"))
    }
    func testInvalidAgeDistanceAndTimezoneCannotSave() {
        var value = MemberPreferences.preview
        value.settings["ageMin"] = .number(50); XCTAssertNotNil(value.validation)
        value.settings["ageMin"] = .null; value.settings["willingToTravelKm"] = .number(501); XCTAssertNotNil(value.validation)
        value.settings["willingToTravelKm"] = .null; value.settings["timezone"] = .string("Mars/Olympus"); XCTAssertNotNil(value.validation)
    }
    func testMembershipAllowsOnlyKnownPayPalManagementDestination() throws {
        func membership(_ url: String, provider: String = "paypal") -> MemberMembership { .init(tier: "MEMBER", status: "active_paid", source: "FOUNDING", photoLimit: 9, billingProvider: provider, nextBillingAt: nil, expiresAt: nil, refreshStatus: "current", managementURL: url, benefits: []) }
        XCTAssertNotNil(membership("https://www.paypal.com/myaccount/autopay/").managementLink)
        for url in ["http://www.paypal.com/myaccount/autopay/", "https://www.paypal.com.evil.invalid/myaccount/autopay/", "https://www.paypal.com/checkout", "https://www.paypal.com/myaccount/autopay/?redirect=other"] { XCTAssertNil(membership(url).managementLink) }
        XCTAssertNil(membership("https://www.paypal.com/myaccount/autopay/", provider: "none").managementLink)
        XCTAssertFalse(MemberMembership.preview.deletionGuidance.contains("Apple"))
    }
    func testCredentialVerificationScopeAndValidation() {
        var input = CredentialInput(); XCTAssertNotNil(input.validation)
        input.label = "Example school"; XCTAssertNil(input.validation)
        input.method = "domain_email"; XCTAssertNotNil(input.validation)
        input.domain = "example.edu"; XCTAssertNil(input.validation)
        var claim = input.previewClaim(); XCTAssertTrue(claim.canRequestVerification)
        claim.status = "rejected"; XCTAssertFalse(claim.canRequestVerification)
        claim.status = "verified"; XCTAssertEqual(claim.statusLabel, "Email domain verified"); XCTAssertFalse(claim.canRequestVerification)
        XCTAssertTrue(CredentialClaim.scopeExplanation.contains("does not certify"))
    }
    @MainActor func testInterruptedDraftIsAccountScopedAndCleared() throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        let drafts = PreferenceDrafts(directory: directory), account = UUID().uuidString
        var edited = MemberPreferences.preview; edited.settings["values"] = .array([.string("Adventure")])
        try drafts.save(.init(original: .preview, edited: edited), account: account)
        XCTAssertEqual(try PreferenceDrafts(directory: directory).read(account: account)?.edited, edited)
        XCTAssertNil(try drafts.read(account: UUID().uuidString))
        try drafts.clear(); XCTAssertNil(try drafts.read(account: account))
    }
}
