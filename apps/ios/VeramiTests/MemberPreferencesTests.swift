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
