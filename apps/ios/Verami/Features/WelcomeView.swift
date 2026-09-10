import SwiftUI

struct WelcomeView: View {
    @Environment(AppStore.self) private var store
    @State private var showSignIn = false
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .center, spacing: 9) {
                    VeramiMark(size: 32)
                    Text("verami").font(.system(size: 33, weight: .regular, design: .serif)).tracking(-1.5)
                    Spacer()
                    Eyebrow(text: "Made for real life")
                }.padding(.top, 16).padding(.bottom, 30)
                ConnectionArtwork().frame(height: 300).clipShape(UnevenRoundedRectangle(topLeadingRadius: 130, bottomLeadingRadius: 24, bottomTrailingRadius: 24, topTrailingRadius: 130))
                    .overlay(alignment: .bottom) { Text("A little intention changes everything.").font(.system(.caption, design: .serif)).foregroundStyle(Palette.forest).padding(.bottom, 18) }
                Eyebrow(text: "Less searching. More meaning.").padding(.top, 32)
                Text("Someone worth\nslowing down for.").font(.system(size: 43, weight: .regular, design: .serif)).tracking(-1.8).fixedSize(horizontal: false, vertical: true).padding(.top, 12)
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
