import SwiftUI

enum Palette {
    static let canvas = adaptive(0xF8F6F0, 0x141E1A)
    static let card = adaptive(0xFFFFFF, 0x1E2B25)
    static let ink = adaptive(0x213D32, 0xEFEDE3)
    static let secondary = adaptive(0x626D63, 0xB3C0B5)
    static let forest = Color(hex: 0x254B3B)
    static let sage = adaptive(0xE9EEDF, 0x304336)
    static let peach = adaptive(0xF3E2D8, 0x49372D)
    static let line = adaptive(0xE2E4D9, 0x3B4A40)
    static let accent = adaptive(0x9C503B, 0xEAB39C)
    static let cream = Color(hex: 0xF5F0DF)
    private static func adaptive(_ light: UInt32, _ dark: UInt32) -> Color {
        Color(uiColor: UIColor { traits in UIColor(rgb: traits.userInterfaceStyle == .dark ? dark : light) })
    }
}
extension UIColor {
    convenience init(rgb: UInt32) { self.init(red: Double((rgb >> 16) & 0xff) / 255, green: Double((rgb >> 8) & 0xff) / 255, blue: Double(rgb & 0xff) / 255, alpha: 1) }
}
extension Color { init(hex: UInt32) { self.init(uiColor: UIColor(rgb: hex)) } }

struct VeramiMark: View {
    var size: CGFloat = 40
    var body: some View {
        Canvas { context, bounds in
            var path = Path()
            path.move(to: CGPoint(x: bounds.width * 0.15, y: bounds.height * 0.22))
            path.addCurve(to: CGPoint(x: bounds.width * 0.5, y: bounds.height * 0.88), control1: CGPoint(x: bounds.width * 0.2, y: bounds.height * 0.5), control2: CGPoint(x: bounds.width * 0.32, y: bounds.height * 0.76))
            path.addCurve(to: CGPoint(x: bounds.width * 0.85, y: bounds.height * 0.22), control1: CGPoint(x: bounds.width * 0.7, y: bounds.height * 0.7), control2: CGPoint(x: bounds.width * 0.82, y: bounds.height * 0.45))
            context.stroke(path, with: .foreground, style: StrokeStyle(lineWidth: size * 0.04, lineCap: .round))
            context.stroke(Path(ellipseIn: CGRect(x: bounds.width * 0.43, y: bounds.height * 0.08, width: bounds.width * 0.14, height: bounds.height * 0.14)), with: .foreground, lineWidth: size * 0.025)
        }.frame(width: size, height: size).accessibilityHidden(true)
    }
}

struct ConnectionArtwork: View {
    var compact = false
    var body: some View {
        GeometryReader { proxy in
            let w = proxy.size.width
            let h = proxy.size.height
            ZStack {
                Palette.sage
                Circle().fill(Color(hex: 0xE9C8B5)).frame(width: w * 0.38).offset(x: w * 0.24, y: -h * 0.24)
                Ellipse().fill(Color(hex: 0xBAC7AE)).frame(width: w * 0.82, height: h * 0.32).offset(y: h * 0.46)
                arch(width: w * 0.44, height: h * 0.85, color: Color(hex: 0x64816B)).rotationEffect(.degrees(-15)).offset(x: -w * 0.16, y: h * 0.20)
                arch(width: w * 0.44, height: h * 0.85, color: Color(hex: 0xE8D6B9)).rotationEffect(.degrees(15)).offset(x: w * 0.17, y: h * 0.16)
                Image(systemName: "sparkle").font(.system(size: compact ? 22 : 35, weight: .ultraLight)).foregroundStyle(Palette.forest).offset(x: w * 0.02, y: -h * 0.21)
            }.frame(width: w, height: h).clipped()
        }.accessibilityHidden(true)
    }
    private func arch(width: CGFloat, height: CGFloat, color: Color) -> some View {
        UnevenRoundedRectangle(topLeadingRadius: width / 2, topTrailingRadius: width / 2)
            .fill(color).overlay {
                UnevenRoundedRectangle(topLeadingRadius: width / 2, topTrailingRadius: width / 2).stroke(Palette.cream.opacity(0.5), lineWidth: 1).padding(14)
            }.frame(width: width, height: height)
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
            }.frame(maxWidth: .infinity, minHeight: 54)
        }.buttonStyle(.plain).foregroundStyle(.white).background(Palette.forest, in: RoundedRectangle(cornerRadius: 18))
            .disabled(loading).opacity(loading ? 0.75 : 1)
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
            Text(title).font(.system(.title2, design: .serif)).foregroundStyle(Palette.ink)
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
            .foregroundStyle(Palette.ink).background(Palette.sage, in: Capsule())
    }
}
struct Avatar: View {
    let name: String
    var size: CGFloat = 50
    var body: some View {
        Text(String(name.prefix(1)).uppercased()).font(.system(size: size * 0.4, weight: .medium, design: .serif))
            .foregroundStyle(Palette.ink).frame(width: size, height: size)
            .background(Palette.sage, in: Circle()).accessibilityHidden(true)
    }
}
struct ErrorNotice: View {
    let message: String
    var retry: (() -> Void)? = nil
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Label(message, systemImage: "exclamationmark.circle").font(.subheadline)
            if let retry { Button("Try again", action: retry).font(.subheadline.weight(.semibold)).frame(minHeight: 44) }
        }.foregroundStyle(Palette.accent).padding(16).frame(maxWidth: .infinity, alignment: .leading).background(Palette.peach, in: RoundedRectangle(cornerRadius: 16))
            .accessibilityIdentifier("errorNotice")
    }
}
struct EmptyState: View {
    let icon: String
    let title: String
    let detail: String
    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: icon).font(.system(size: 32, weight: .light)).foregroundStyle(Palette.ink).frame(width: 76, height: 76).background(Palette.sage, in: Circle())
            Text(title).font(.system(.title2, design: .serif)).foregroundStyle(Palette.ink)
            Text(detail).font(.body).foregroundStyle(Palette.secondary).multilineTextAlignment(.center)
        }.padding(30).frame(maxWidth: .infinity).card()
    }
}
extension View {
    func card() -> some View { background(Palette.card, in: RoundedRectangle(cornerRadius: 24)).overlay(RoundedRectangle(cornerRadius: 24).stroke(Palette.line.opacity(0.6), lineWidth: 1)) }
    func screen() -> some View { background(Palette.canvas.ignoresSafeArea()).foregroundStyle(Palette.ink) }
}

#Preview { VStack { ConnectionArtwork().frame(height: 250); VeramiMark(size: 70); PrimaryButton(title: "Find your kind of connection", icon: "arrow.right") {} }.padding().screen() }
