import SwiftUI
import ImageIO

@MainActor final class MemberPhotoCache {
    static let shared = MemberPhotoCache()
    private let cache = NSCache<NSURL, UIImage>()
    private var generation = 0
    private let session: URLSession
    init() {
        cache.totalCostLimit = 32 * 1024 * 1024; cache.countLimit = 40
        let config = URLSessionConfiguration.ephemeral; config.urlCache = nil; config.httpCookieStorage = nil
        session = URLSession(configuration: config, delegate: SecureRedirectDelegate(), delegateQueue: nil)
    }
    static func url(_ raw: String?, baseURL: URL = AppEnvironment.current.apiOrigin) -> URL? {
        guard let raw else { return nil }
        let path = raw.hasPrefix("profile-photos/") ? "/uploads/" + raw : raw
        guard let url = URL(string: path, relativeTo: baseURL)?.absoluteURL,
              url.scheme == "https", url.user == nil, url.password == nil else { return nil }
        return url
    }
    func load(_ url: URL) async throws -> UIImage {
        if let image = cache.object(forKey: url as NSURL) { return image }
        let epoch = generation
        let (data, response) = try await session.data(from: url)
        try Task.checkCancellation()
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode), data.count <= 25_000_000 else { throw APIError.invalidResponse }
        let cgImage = try await Task.detached(priority: .utility) {
            guard let source = CGImageSourceCreateWithData(data as CFData, nil),
                  let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 1400, kCGImageSourceShouldCacheImmediately: true] as CFDictionary) else { throw APIError.invalidResponse }
            return image
        }.value
        try Task.checkCancellation()
        let image = UIImage(cgImage: cgImage)
        guard epoch == generation else { throw CancellationError() }
        cache.setObject(image, forKey: url as NSURL, cost: cgImage.bytesPerRow * cgImage.height)
        return image
    }
    func clear() { generation += 1; cache.removeAllObjects() }
}

struct MemberPhoto: View {
    let path: String?
    var label = "Profile photo"
    @Environment(AppStore.self) private var store
    @State private var photo: UIImage?
    @State private var failed = false
    @State private var attempt = 0
    var body: some View {
        GeometryReader { proxy in
            ZStack {
                Palette.softSurface
                if let photo { Image(uiImage: photo).resizable().scaledToFill().frame(width: proxy.size.width, height: proxy.size.height).clipped() }
                else if failed {
                    if proxy.size.height < 150 {
                        Button { attempt += 1 } label: { Image(systemName: "photo").font(.title2).frame(maxWidth: .infinity, maxHeight: .infinity) }.accessibilityLabel("Reload unavailable photo")
                    } else {
                        VStack(spacing: 8) { Image(systemName: "photo").font(.title2); Text("Photo unavailable"); Button("Reload photo") { attempt += 1 }.frame(minHeight: 44) }.font(.caption).foregroundStyle(Palette.secondary)
                    }
                }
                else { ProgressView().tint(Palette.interactive) }
            }.frame(width: proxy.size.width, height: proxy.size.height)
        }.accessibilityLabel(label)
            .task(id: "\(path ?? "")-\(attempt)") {
                photo = nil; failed = false
                if store.isPreview, let asset = PreviewContent.portraitAsset(for: path) { photo = UIImage(named: asset); failed = photo == nil; return }
                guard let url = MemberPhotoCache.url(path) else { failed = true; return }
                do { photo = try await MemberPhotoCache.shared.load(url) } catch is CancellationError {} catch { failed = true }
            }
    }
}

struct ProfileGallery: View {
    let profile: Profile?
    @State private var index = 0
    var body: some View {
        if let photos = profile?.photos, !photos.isEmpty {
            TabView(selection: $index) {
                ForEach(Array(photos.enumerated()), id: \.offset) { offset, path in
                    MemberPhoto(path: path, label: "\(profile?.displayName ?? "Member"), photo \(offset + 1) of \(photos.count)").tag(offset)
                }
            }.tabViewStyle(.page).accessibilityHint("Swipe to see more photos")
        } else { ProfileArtwork(profile: profile) }
    }
}
