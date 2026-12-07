import SwiftUI
import PhotosUI
import ImageIO

struct PhotosView: View {
    private struct Response: Decodable, Sendable { let photos: [String]; let photoIds: [String]? }
    @Environment(AppStore.self) private var store
    @State private var selection: PhotosPickerItem?
    @State private var selectedData: Data?
    @State private var busy = false
    @State private var error: String?
    @State private var status: String?
    @State private var removing: Int?
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                SectionHeading(title: "A little more you.", subtitle: "Choose clear, recent photos that show your face and the things you enjoy.")
                ForEach(Array((store.profile?.photos ?? []).enumerated()), id: \.offset) { index, path in
                    VStack(alignment: .leading) {
                        MemberPhoto(path: path, label: "Your photo \(index + 1)").frame(height: 300).clipShape(RoundedRectangle(cornerRadius: 20))
                        Button("Remove photo \(index + 1)", role: .destructive) { removing = index }.frame(minHeight: 44).disabled(busy)
                    }
                }
                PhotosPicker(selection: $selection, matching: .images, photoLibrary: .shared()) { Label("Choose a photo", systemImage: "photo.badge.plus").frame(maxWidth: .infinity, minHeight: 52).background(Palette.softSurface, in: RoundedRectangle(cornerRadius: 18)) }.disabled(busy)
                if let selectedData, let image = UIImage(data: selectedData) {
                    Image(uiImage: image).resizable().scaledToFit().clipShape(RoundedRectangle(cornerRadius: 22))
                    PrimaryButton(title: "Add to my profile", loading: busy) { Task { await upload(selectedData) } }
                }
                if let status { Text(status).font(.subheadline).foregroundStyle(Palette.secondary) }
                if let error { ErrorNotice(message: error) }
                Text("Only the photo you select is shared. Verami removes its location metadata before upload.").font(.caption).foregroundStyle(Palette.secondary)
            }.padding(24)
        }.screen().navigationTitle("Your photos").navigationBarTitleDisplayMode(.inline)
            .task(id: selection) { await preparePhoto() }
            .confirmationDialog("Remove this profile photo?", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } })) { if let index = removing { Button("Remove photo", role: .destructive) { Task { await remove(index) } } } }
    }
    private func preparePhoto() async {
        guard let selection else { return }; busy = true; error = nil; status = nil; defer { busy = false }
        do {
            guard let data = try await selection.loadTransferable(type: Data.self), data.count <= 25_000_000,
                  let source = CGImageSourceCreateWithData(data as CFData, nil),
                  let thumbnail = CGImageSourceCreateThumbnailAtIndex(source, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 1600] as CFDictionary),
                  let jpeg = UIImage(cgImage: thumbnail).jpegData(compressionQuality: 0.85) else { throw APIError.server(400, "Please choose a smaller, readable photo.") }
            try Task.checkCancellation(); selectedData = jpeg
        } catch is CancellationError {} catch { self.error = error.localizedDescription }
    }
    private func upload(_ data: Data) async {
        if store.isPreview { status = "Preview only. Your photo was not uploaded."; return }
        busy = true; error = nil; defer { busy = false }
        do {
            let boundary = "Verami-" + UUID().uuidString
            var body = Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"profile.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n".utf8)
            body.append(data); body.append(Data("\r\n--\(boundary)--\r\n".utf8))
            let result: Response = try await store.api.request("/v1/me/profile/photos/upload", method: "POST", body: body, headers: ["Content-Type": "multipart/form-data; boundary=\(boundary)"])
            apply(result); selectedData = nil; selection = nil; status = "Your photo has been added."
        } catch { self.error = error.localizedDescription }
    }
    private func remove(_ index: Int) async {
        if store.isPreview { status = "Preview only. No photo was removed."; return }
        busy = true; error = nil; defer { busy = false; removing = nil }
        // The server deletes by position only when the identity still matches what this screen showed.
        guard let ids = store.profile?.photoIds, ids.count == store.profile?.photos.count, ids.indices.contains(index) else {
            error = "Your photos changed. Check them and try again."; await store.refresh(); return
        }
        struct Request: Encodable { let photoId: String }
        do {
            let result: Response = try await store.api.request("/v1/me/profile/photos/\(index)", method: "DELETE", body: APIClient.json(Request(photoId: ids[index])))
            apply(result)
        } catch APIError.server(409, let message) {
            self.error = message; await store.refresh()
        } catch { self.error = error.localizedDescription }
    }
    private func apply(_ result: Response) {
        store.profile?.photos = result.photos; store.profile?.photoIds = result.photoIds
    }
}
