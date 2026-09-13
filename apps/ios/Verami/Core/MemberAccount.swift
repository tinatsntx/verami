import Foundation
import Observation

struct MemberMembership: Codable, Sendable {
    let tier: String
    let status: String
    let source: String?
    let photoLimit: Int
    let billingProvider: String
    let nextBillingAt: String?
    let expiresAt: String?
    let refreshStatus: String
    let managementURL: String?
    let benefits: [String]
    var name: String { switch tier { case "FREE_CORE": "Free Core"; case "FOUNDING": "Founding member"; case "MEMBER": "Verified member"; default: "Membership" } }
    var statusLabel: String { switch status { case "inactive": "Free access"; case "active_trial": "Trial active"; case "active_paid": "Active"; case "past_due": "Payment needs attention"; case "canceled": "Canceled"; default: "Status unavailable" } }
    var providerLabel: String { switch billingProvider { case "paypal": "PayPal"; case "stripe": "Stripe"; case "none": "No recurring billing identified"; default: "Billing provider unknown" } }
    var managementLink: URL? {
        guard billingProvider == "paypal", let managementURL, let url = URL(string: managementURL),
              url.scheme == "https", ["www.paypal.com", "www.sandbox.paypal.com"].contains(url.host ?? ""),
              url.path == "/myaccount/autopay/" || url.path == "/myaccount/autopay",
              url.user == nil, url.password == nil, url.port == nil, url.query == nil, url.fragment == nil else { return nil }
        return url
    }
    var deletionGuidance: String {
        switch billingProvider {
        case "paypal": "Review your existing automatic payment in PayPal before deleting your account. PayPal provides cancellation and payment-method controls."
        case "stripe": "Your billing provider is Stripe. Contact support@verami.app to review cancellation of your existing subscription before deleting your account."
        case "none": "No recurring subscription is identified for this account. Founding or referral access alone does not imply recurring billing."
        default: "We couldn’t identify your billing provider. Contact support@verami.app if you have an existing subscription; account deletion remains available."
        }
    }
    static let preview = MemberMembership(tier: "FOUNDING", status: "active_paid", source: "FOUNDING", photoLimit: 6, billingProvider: "none", nextBillingAt: nil, expiresAt: nil, refreshStatus: "not_applicable", managementURL: nil, benefits: ["Higher curated-drop cadence and queue priority", "Priority concierge handling", "Existing verification and safety protections"])
}

struct EmailPreferences: Codable, Equatable, Sendable {
    var launch = false
    var product = false
    var canSubscribe = false
    var updatedAt: String?
    static let preview = EmailPreferences(launch: false, product: false, canSubscribe: true)
}

// Separate channel states keep a failed push request from disabling email controls.
@MainActor @Observable final class CommunicationSettings {
    var push = NotificationPreferences()
    var email = EmailPreferences()
    var savedEmail: EmailPreferences?
    var savedPush: NotificationPreferences?
    var pushLoaded = false
    var pushBusy = false
    var emailBusy = false
    var pushError: String?
    var emailError: String?
    var pushResult: String?
    var emailResult: String?
    func loadPush(api: APIClient) async {
        guard !pushBusy, savedPush == nil || savedPush == push else { return }; pushBusy = true; pushError = nil
        defer { pushBusy = false }
        do { push = try await api.request("/v1/mobile/notifications"); pushLoaded = true; savedPush = push }
        catch is CancellationError {} catch { pushError = error.localizedDescription }
    }
    func loadEmail(api: APIClient) async {
        guard !emailBusy, savedEmail == nil || savedEmail == email else { return }; emailBusy = true; emailError = nil
        defer { emailBusy = false }
        do { let result: DataEnvelope<EmailPreferences> = try await api.request("/v1/account/email-preferences"); email = result.data; savedEmail = result.data }
        catch is CancellationError {} catch { emailError = error.localizedDescription }
    }
    func saveEmail(api: APIClient, unsubscribeAll: Bool = false) async {
        guard !emailBusy, let savedEmail else { return }
        var patch: [String: Bool] = [:]
        if unsubscribeAll || email.launch != savedEmail.launch { patch["launch"] = unsubscribeAll ? false : email.launch }
        if unsubscribeAll || email.product != savedEmail.product { patch["product"] = unsubscribeAll ? false : email.product }
        guard !patch.isEmpty else { emailResult = "Your email preferences are up to date."; return }
        emailBusy = true; emailError = nil; emailResult = nil
        defer { emailBusy = false }
        do {
            let response: DataEnvelope<EmailPreferences> = try await api.request("/v1/account/email-preferences", method: "PATCH", body: APIClient.json(patch))
            email = response.data; self.savedEmail = response.data
            emailResult = unsubscribeAll ? "Unsubscribed from all optional emails." : "Email preferences saved."
        } catch is CancellationError {} catch { emailError = error.localizedDescription }
    }
}
