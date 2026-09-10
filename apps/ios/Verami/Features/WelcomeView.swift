import SwiftUI

struct WelcomeView: View {
    @Environment(AppStore.self) private var store
    @State private var showSignIn = false
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .center, spacing: 9) {
                    VeramiWordmark()
                    Spacer()
                    Eyebrow(text: "Made for real life")
                }.padding(.top, 16).padding(.bottom, 30)
                ConnectionArtwork().frame(height: 300).clipShape(UnevenRoundedRectangle(topLeadingRadius: 28, bottomLeadingRadius: 28, bottomTrailingRadius: 28, topTrailingRadius: 28))
                    .overlay(alignment: .bottom) { Text("A little intention changes everything.").font(.system(.caption, design: .default)).foregroundStyle(Palette.interactive).padding(.bottom, 18) }
                Eyebrow(text: "Less searching. More meaning.").padding(.top, 32)
                Text("Someone worth\nslowing down for.").font(.system(size: 43, weight: .bold, design: .default)).tracking(-1.8).fixedSize(horizontal: false, vertical: true).padding(.top, 12)
                Text("Thoughtful introductions. A little guidance.\nMore room for a connection that feels like you.")
                    .font(.body).lineSpacing(4).foregroundStyle(Palette.secondary).padding(.top, 16).padding(.bottom, 28)
                PrimaryButton(title: "Find your kind of connection", icon: "arrow.right") { showSignIn = true }.accessibilityIdentifier("getStarted")
                Button("Take a look around") { store.startPreview() }.font(.subheadline.weight(.semibold)).frame(maxWidth: .infinity, minHeight: 54).accessibilityIdentifier("explorePreview")
                HStack(spacing: 6) { Image(systemName: "leaf"); Text("Intentional dating. Texas beginnings.") }.font(.caption).foregroundStyle(Palette.secondary).frame(maxWidth: .infinity).padding(.top, 10)
                if let error = store.error { ErrorNotice(message: error).padding(.top, 20) }
            }.padding(.horizontal, 26).padding(.bottom, 30)
        }.screen().sheet(isPresented: $showSignIn) { SignInView() }
    }
}
