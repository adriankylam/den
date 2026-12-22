import SwiftUI
import VisionKit

/// First run, or after this iPhone was removed: link it with the code from the web page.
struct PairView: View {
    @EnvironmentObject private var model: Model
    @State private var scanning = false
    @State private var code = ""
    @State private var problem: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Image("Logo")
                    .resizable().frame(width: 88, height: 88)
                    .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
                    .frame(maxWidth: .infinity)
                    .accessibilityHidden(true)
                Text("Link this iPhone").font(.largeTitle.bold())
                Text("On a computer, open Schnauzer, scroll to **iPhone app** and choose **Link an iPhone**. Then scan the code it shows.")
                    .foregroundStyle(.secondary)
                if let notice = model.notice {
                    Label(notice, systemImage: "exclamationmark.triangle").foregroundStyle(Color.warn)
                }
                Button {
                    problem = nil
                    scanning = true
                } label: {
                    Label("Scan link code", systemImage: "qrcode.viewfinder").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(!ScannerView.isAvailable)

                VStack(alignment: .leading, spacing: 8) {
                    Text("Or paste the code").font(.headline)
                    TextField("schnauzer://pair?…", text: $code, axis: .vertical)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .font(.system(.footnote, design: .monospaced))
                        .padding(10)
                        .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 10))
                    Button("Link") { link(code) }.buttonStyle(.bordered).disabled(code.isEmpty)
                }
                Button("Look around with sample data") { model.showSample() }
                if let problem { Text(problem).foregroundStyle(Color.bad) }
            }
            .padding(24)
        }
        .sheet(isPresented: $scanning) {
            ScannerView { text in
                scanning = false
                link(text)
            }
            .ignoresSafeArea()
        }
    }

    private func link(_ text: String) {
        if !model.pair(with: text) { problem = "That isn’t a Schnauzer link code. Make a new one on the web page." }
    }
}

/// The camera, looking for a Schnauzer link code.
struct ScannerView: UIViewControllerRepresentable {
    let found: (String) -> Void

    static var isAvailable: Bool { DataScannerViewController.isSupported && DataScannerViewController.isAvailable }

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let scanner = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])], isHighlightingEnabled: true)
        scanner.delegate = context.coordinator
        return scanner
    }

    func updateUIViewController(_ scanner: DataScannerViewController, context: Context) {
        if !scanner.isScanning { try? scanner.startScanning() }
    }

    func makeCoordinator() -> Coordinator { Coordinator(found: found) }

    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        private let found: (String) -> Void
        private var done = false
        init(found: @escaping (String) -> Void) { self.found = found }

        func dataScanner(_ scanner: DataScannerViewController, didAdd items: [RecognizedItem], allItems: [RecognizedItem]) {
            for item in items {
                if case .barcode(let code) = item, let text = code.payloadStringValue, !done, PairLink.parse(text) != nil {
                    done = true
                    UINotificationFeedbackGenerator().notificationOccurred(.success)
                    found(text)
                }
            }
        }
    }
}
