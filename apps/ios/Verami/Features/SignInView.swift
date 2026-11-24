import AuthenticationServices
import SwiftUI

struct SignInView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var authentication = WebAuthentication()
    @State private var adult = false
    @State private var busy = false
    @State private var error: String?
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    VeramiMark(size: 65)
                    Eyebrow(text: "Your next chapter")
                    Text("Come as you are.").font(.system(size: 39, design: .default)).tracking(-1)
                    Text("Sign in or create your Verami account in a secure browser. Your introductions, conversations, and progress come with you.").foregroundStyle(Palette.secondary).lineSpacing(4)
                    Toggle("I am 18 or older", isOn: $adult).tint(Palette.primary).padding(18).card().accessibilityIdentifier("adultConfirmation")
                    PrimaryButton(title: "Continue securely", icon: "lock", loading: busy) { Task { await signIn() } }.disabled(!adult).opacity(adult ? 1 : 0.5).accessibilityIdentifier("secureSignIn")
                    if let error { ErrorNotice(message: error) }
                    Text("You’ll return here after signing in. Your password is never shared with the app.").font(.caption).foregroundStyle(Palette.secondary)
                    HStack(spacing: 24) {
                        Link("Privacy", destination: URL(string: "https://www.verami.app/privacy")!)
                        Link("Terms", destination: URL(string: "https://www.verami.app/terms")!)
                    }.font(.subheadline).frame(minHeight: 44)
                }.padding(28)
            }.screen().navigationTitle("Welcome to Verami").navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { authentication.cancel(); dismiss() } } }
        }.onDisappear { authentication.cancel() }
    }
    private func signIn() async {
        guard adult, !busy else { return }
        busy = true; error = nil
        defer { busy = false }
        do {
            let authorization = try await authentication.authenticate()
            let response: TokenResponse = try await store.api.request("/v1/auth/native/exchange", method: "POST", body: APIClient.json(["code": authorization.code, "verifier": authorization.verifier]), authenticated: false)
            try await store.signedIn(response.credentials)
            dismiss()
        } catch let authError as ASWebAuthenticationSessionError where authError.code == .canceledLogin { }
        catch is CancellationError { }
        catch { self.error = error.localizedDescription }
    }
}
