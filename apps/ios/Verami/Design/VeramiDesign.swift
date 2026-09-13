import SwiftUI

// Light colors mirror landing/styles.20260430.css, the public Verami website.
// The logo retains its original #4F46E5 artwork from the shared brand assets.
enum Palette {
    static let canvas = adaptive(0xF8F8FC, 0x141521)
    static let card = adaptive(0xFFFFFF, 0x202236)
    static let ink = adaptive(0x15172D, 0xF3F4FF)
    static let wordmark = adaptive(0x1F2937, 0xF3F4FF)
    static let secondary = adaptive(0x5A5F84, 0xB7BBD7)
    static let primary = Color(hex: 0x6B5CFF)
    static let interactive = adaptive(0x5548E6, 0xB2ABFF)
    static let softSurface = adaptive(0xF2F4FF, 0x2B2B4C)
    static let coralSurface = adaptive(0xFFE7E2, 0x422E38)
    static let line = adaptive(0xE4E7F8, 0x3B3E5C)
    static let coral = Color(hex: 0xFF6B57)
    static let accent = adaptive(0xA83A2C, 0xFFAA9D)
    static let mint = Color(hex: 0x1FCFBB)
    private static func adaptive(_ light: UInt32, _ dark: UInt32) -> Color {
        Color(uiColor: UIColor { traits in UIColor(rgb: traits.userInterfaceStyle == .dark ? dark : light) })
    }
}
extension UIColor {
    convenience init(rgb: UInt32) { self.init(red: Double((rgb >> 16) & 0xff) / 255, green: Double((rgb >> 8) & 0xff) / 255, blue: Double(rgb & 0xff) / 255, alpha: 1) }
}
extension Color { init(hex: UInt32) { self.init(uiColor: UIColor(rgb: hex)) } }

struct VeramiMark: View {
    @Environment(\.colorScheme) private var colorScheme
    var size: CGFloat = 40
    var body: some View {
        Image("VeramiMark").renderingMode(.original).resizable().scaledToFit()
            .frame(width: size, height: size)
            .background(colorScheme == .dark ? Color.white : Color.clear, in: RoundedRectangle(cornerRadius: size * 0.2))
            .accessibilityHidden(true)
    }
}

/// Matches the public site's original mark and capitalized, bold sans-serif wordmark.
struct VeramiWordmark: View {
    var size: CGFloat = 36
    var body: some View {
        HStack(spacing: size * 0.27) {
            VeramiMark(size: size)
            Text("Verami").font(.system(size: size * 0.67, weight: .heavy)).tracking(-0.5)
                .foregroundStyle(Palette.wordmark)
        }.accessibilityElement(children: .ignore).accessibilityLabel("Verami")
    }
}

struct ConnectionArtwork: View {
    var compact = false
    var body: some View {
        GeometryReader { proxy in
            ZStack {
                Palette.softSurface
                LinearGradient(colors: [Palette.primary.opacity(0.13), .clear, Palette.coral.opacity(0.15)], startPoint: .topLeading, endPoint: .bottomTrailing)
                Image("ConnectionArtwork").renderingMode(.original).resizable().scaledToFit()
                    .frame(width: compact ? proxy.size.width * 0.65 : proxy.size.width * 0.94)
                    .offset(x: compact ? proxy.size.width * 0.22 : 0, y: compact ? 20 : -8)
            }.frame(width: proxy.size.width, height: proxy.size.height).clipped()
        }.accessibilityHidden(true)
    }
}

struct PrimaryButton: View {
    let title: String
    var icon: String? = nil
    var loading = false
    var action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                if loading { ProgressView().tint(.white) }
                Text(title).font(.system(.body, design: .rounded, weight: .semibold))
                if let icon, !loading { Image(systemName: icon) }
            }.frame(maxWidth: .infinity, minHeight: 30)
        }.buttonStyle(VeramiActionStyle())
            .disabled(loading).opacity(loading ? 0.75 : 1)
    }
}

struct VeramiActionStyle: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.isEnabled) private var enabled
    var prominent = true
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.body.weight(.semibold))
            .padding(.horizontal, 18).padding(.vertical, 14)
            .frame(maxWidth: .infinity, minHeight: 52)
            .foregroundStyle(prominent ? Color.white : Palette.interactive)
            .background(prominent ? Palette.primary : Palette.softSurface, in: RoundedRectangle(cornerRadius: 18))
            .contentShape(RoundedRectangle(cornerRadius: 18))
            .opacity(enabled ? (configuration.isPressed ? 0.85 : 1) : 0.5)
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.985 : 1)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.16), value: configuration.isPressed)
    }
}

struct SettingsIntro: View {
    let icon: String
    let title: String
    let detail: String
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Image(systemName: icon).font(.title2).foregroundStyle(Palette.interactive)
                .frame(width: 50, height: 50).background(Palette.softSurface, in: RoundedRectangle(cornerRadius: 17)).accessibilityHidden(true)
            Text(title).font(.title2.bold()).tracking(-0.4).fixedSize(horizontal: false, vertical: true)
            Text(detail).font(.subheadline).foregroundStyle(Palette.secondary).fixedSize(horizontal: false, vertical: true)
        }.frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 10)
    }
}

struct StatusNotice: View {
    let title: String
    var detail: String? = nil
    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: "checkmark.circle.fill").foregroundStyle(Palette.interactive).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 5) {
                Text(title).font(.subheadline.weight(.semibold))
                if let detail { Text(detail).font(.caption).foregroundStyle(Palette.secondary) }
            }.fixedSize(horizontal: false, vertical: true)
        }.padding(16).frame(maxWidth: .infinity, alignment: .leading)
            .background(Palette.softSurface, in: RoundedRectangle(cornerRadius: 16))
            .accessibilityElement(children: .combine)
    }
}

struct Eyebrow: View {
    let text: String
    var body: some View { Text(text.uppercased()).font(.system(.caption2, design: .rounded, weight: .bold)).tracking(2.4).foregroundStyle(Palette.secondary) }
}
struct SectionHeading: View {
    let title: String
    var subtitle: String? = nil
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.system(.title2, design: .default, weight: .semibold)).foregroundStyle(Palette.ink)
            if let subtitle { Text(subtitle).font(.subheadline).foregroundStyle(Palette.secondary) }
        }.frame(maxWidth: .infinity, alignment: .leading)
    }
}
struct Pill: View {
    let text: String
    var icon: String? = nil
    var body: some View {
        HStack(spacing: 5) {
            if let icon { Image(systemName: icon) }
            Text(text)
        }.font(.caption.weight(.medium)).padding(.horizontal, 11).padding(.vertical, 7)
            .foregroundStyle(Palette.ink).background(Palette.softSurface, in: Capsule())
    }
}
struct Avatar: View {
    let name: String
    var size: CGFloat = 50
    var body: some View {
        Text(String(name.prefix(1)).uppercased()).font(.system(size: size * 0.4, weight: .medium, design: .default))
            .foregroundStyle(Palette.ink).frame(width: size, height: size)
            .background(Palette.softSurface, in: Circle()).accessibilityHidden(true)
    }
}
struct ErrorNotice: View {
    let message: String
    var retry: (() -> Void)? = nil
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Label(message, systemImage: "exclamationmark.circle").font(.subheadline)
            if let retry { Button("Try again", action: retry).font(.subheadline.weight(.semibold)).frame(minHeight: 44) }
        }.foregroundStyle(Palette.accent).padding(16).frame(maxWidth: .infinity, alignment: .leading).background(Palette.coralSurface, in: RoundedRectangle(cornerRadius: 16))
            .accessibilityIdentifier("errorNotice")
    }
}
struct EmptyState: View {
    let icon: String
    let title: String
    let detail: String
    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: icon).font(.system(size: 32, weight: .light)).foregroundStyle(Palette.ink).frame(width: 76, height: 76).background(Palette.softSurface, in: Circle())
            Text(title).font(.system(.title2, design: .default, weight: .semibold)).foregroundStyle(Palette.ink)
            Text(detail).font(.body).foregroundStyle(Palette.secondary).multilineTextAlignment(.center)
        }.padding(30).frame(maxWidth: .infinity).card()
    }
}
extension View {
    func card() -> some View { background(Palette.card, in: RoundedRectangle(cornerRadius: 24)).overlay(RoundedRectangle(cornerRadius: 24).stroke(Palette.line.opacity(0.6), lineWidth: 1)) }
    func screen() -> some View { background(Palette.canvas.ignoresSafeArea()).foregroundStyle(Palette.ink) }
}

#Preview { VStack { ConnectionArtwork().frame(height: 250); VeramiMark(size: 70); PrimaryButton(title: "Find your kind of connection", icon: "arrow.right") {} }.padding().screen() }
