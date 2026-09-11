import XCTest
@testable import Verami

final class ConversationTests: XCTestCase {
    @MainActor func testInterruptedSendKeepsIdentifierAndOriginalTextUntilAcknowledged() throws {
        let root = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        let drafts = ConversationDrafts(directory: root)
        let account = UUID().uuidString, conversation = UUID().uuidString
        var draft = ConversationDrafts.Draft(text: "Hello there")
        draft.pendingMode = "comms"; draft.pendingConnectionID = conversation
        let first = try XCTUnwrap(draft.prepare())
        draft.text = "A new thought"
        try drafts.save(draft, account: account, conversation: conversation)
        var restored = drafts.read(account: account, conversation: conversation)
        XCTAssertEqual(restored.pendingMode, "comms"); XCTAssertEqual(restored.pendingConnectionID, conversation)
        let retry = try XCTUnwrap(restored.prepare())
        XCTAssertEqual(retry.0, "Hello there"); XCTAssertEqual(retry.1, first.1)
        restored.sent(); XCTAssertEqual(restored.text, "A new thought"); XCTAssertNil(restored.requestID); XCTAssertNil(restored.pendingMode); XCTAssertNil(restored.pendingConnectionID)
        XCTAssertEqual(drafts.read(account: UUID().uuidString, conversation: conversation).text, "")
        try drafts.clear(); XCTAssertEqual(drafts.read(account: account, conversation: conversation).text, "")
    }
    func testMergingOverlappingHistoryPreservesEveryMessageInChronologicalOrder() {
        let all = (0..<123).map { Message(id: String(format: "%03d", $0), text: "Message \($0)", isYou: false, createdAt: Date(timeIntervalSince1970: Double($0)).ISO8601Format()) }
        let merged = Message.merging(Array(all.suffix(100)), Array(all.prefix(30)))
        XCTAssertEqual(merged.map(\.id), all.map(\.id))
        XCTAssertEqual(Message.merging(merged, Array(all.suffix(5))).count, 123)
    }
    func testConnectionPageUsesIndependentCursor() throws {
        let page = try JSONDecoder().decode(ConnectionsPage.self, from: Data(#"{"connections":[],"nextCursor":"opaque-next-page"}"#.utf8))
        XCTAssertTrue(page.connections.isEmpty); XCTAssertEqual(page.nextCursor, "opaque-next-page")
    }
}
