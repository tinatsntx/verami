import Foundation

struct CredentialClaim: Codable, Identifiable, Sendable {
    let id: String
    let type: String
    let label: String
    let domain: String?
    let licenseState: String?
    let licenseNumber: String?
    var status: String
    let method: String
    var verificationEmail: String?
    var verificationEmailSentAt: String?
    var verifiedAt: String?
    var icon: String { switch type { case "education": "graduationcap"; case "employer": "building.2"; default: "checkmark.seal" } }
    var statusLabel: String { switch status { case "pending": "Verification pending"; case "verified": method == "domain_email" ? "Email domain verified" : "Verified"; case "rejected": "Claim rejected"; default: "Unverified claim" } }
    var canRequestVerification: Bool { method == "domain_email" && ["unverified", "pending"].contains(status) }
    static let scopeExplanation = "Domain verification confirms access to an email domain. It does not certify employment, enrollment, qualifications, or licensing."
}
struct CredentialList: Decodable, Sendable { let items: [CredentialClaim] }
struct CredentialResponse: Decodable, Sendable { let claim: CredentialClaim }
struct CredentialInput: Codable, Sendable {
    var type = "education"
    var label = ""
    var domain: String?
    var licenseState: String?
    var licenseNumber: String?
    var method = "self_attested"
    var validation: String? {
        let name = label.trimmingCharacters(in: .whitespacesAndNewlines)
        if name.count < 2 || name.count > 200 { return "Use 2–200 characters for the school, employer, or license name." }
        if method == "domain_email" {
            guard let domain, domain.count <= 200, domain.contains("."), !domain.contains("@"), !domain.contains("/"), !domain.contains(where: \.isWhitespace) else { return "Enter the organization’s email domain, such as example.edu." }
        }
        if (licenseState?.count ?? 0) > 32 || (licenseNumber?.count ?? 0) > 128 { return "Shorten the license state or number." }
        return nil
    }
    func previewClaim() -> CredentialClaim { .init(id: UUID().uuidString, type: type, label: label.trimmingCharacters(in: .whitespacesAndNewlines), domain: domain, licenseState: licenseState, licenseNumber: licenseNumber, status: "unverified", method: method) }
}
