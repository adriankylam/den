import SwiftUI

/// First run (or after the device was removed): link this iPhone with the code the
/// website shows. Each app's words are in its PairText.
struct PairView: View {
    @EnvironmentObject private var session: Session
    @State private var scanning = false
    @State private var code = ""
    @State private var problem: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    Image("Logo")
                        .resizable().frame(width: 88, height: 88)
                        .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
                        .frame(maxWidth: .infinity)
                        .accessibilityHidden(true)
                    Text("Link this iPhone").font(.largeTitle.bold())
                    Text(PairText.help)
                        .foregroundStyle(.secondary)
                    if let notice = session.notice {
                        Label(notice, systemImage: "exclamationmark.triangle")
                            .foregroundStyle(.orange)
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
                        TextField(LinkedApp.scheme + "://pair?…", text: $code, axis: .vertical)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .font(.system(.footnote, design: .monospaced))
                            .padding(10)
                            .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 10))
                        Button("Link") { link(code) }
                            .buttonStyle(.bordered)
                            .disabled(code.isEmpty)
                    }
                    if let problem {
                        Text(problem).foregroundStyle(.red)
                    }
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
    }

    private func link(_ text: String) {
        if !session.pair(with: text) {
            problem = "That isn't a \(LinkedApp.name) link code. Make a new one in \(PairText.place) on the web."
        }
    }
}
