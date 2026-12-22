import SwiftUI

/// Settings > Parcel alerts: what Paws Parcels sends to this iPhone. The alerts come through
/// Howl (app "Parcels"); the settings live in Paws and are the same as on its Parcels page.
/// Read and saved through Dogear's /hub/parcels/* routes (owner only).
struct ParcelChoice: Identifiable, Hashable {
    let id: String
    let name: String
}

struct ParcelAlertsView: View {
    @EnvironmentObject private var session: Session

    @State private var loaded = false
    @State private var failure: String?
    @State private var note: String?
    @State private var howlReady = true
    @State private var sounds: [ParcelChoice] = [ParcelChoice(id: "", name: "Howl default")]

    @State private var notify = "key"
    @State private var dogear = true
    @State private var sound = ""
    @State private var soundDelivered = ""
    @State private var urgent = true
    @State private var etaChange = true
    @State private var morning = -1
    @State private var quiet = true
    @State private var quietFrom = 22
    @State private var quietTo = 8

    private static let modes: [ParcelChoice] = [
        ParcelChoice(id: "key", name: "Key moments"),
        ParcelChoice(id: "all", name: "Every status change"),
        ParcelChoice(id: "updates", name: "Every carrier update"),
        ParcelChoice(id: "delivered", name: "Delivered only"),
        ParcelChoice(id: "off", name: "Nothing"),
    ]

    var body: some View {
        Form {
            if let failure {
                Section { Text(failure).foregroundStyle(.secondary) }
            } else if !loaded {
                Section { ProgressView() }
            } else {
                Section {
                    Toggle("Send to this iPhone", isOn: saving($dogear, "dogear") { $0 })
                        .disabled(!howlReady)
                    Picker("Alert me about", selection: saving($notify, "notify") { $0 }) {
                        ForEach(Self.modes) { Text($0.name).tag($0.id) }
                    }
                    Toggle("When the delivery date changes", isOn: saving($etaChange, "eta_change") { $0 })
                } footer: {
                    Text(howlReady
                         ? "Key moments: out for delivery, ready to collect, a missed delivery, a problem and delivered. Every carrier update also alerts on scans that don't change the status."
                         : "Paws can't reach Howl yet, so alerts can't come to Dogear.")
                }

                Section {
                    Picker("Sound", selection: saving($sound, "sound") { $0 }) {
                        ForEach(sounds) { Text($0.name).tag($0.id) }
                    }
                    Picker("Delivered", selection: saving($soundDelivered, "sound_delivered") { $0 }) {
                        Text("Same sound").tag("")
                        ForEach(sounds.filter { !$0.id.isEmpty }) { Text($0.name).tag($0.id) }
                    }
                    Toggle("Time-sensitive", isOn: saving($urgent, "urgent") { $0 })
                } header: { Text("Sound") } footer: {
                    Text("Time-sensitive alerts (out for delivery, ready to collect, problems) show through Focus.")
                }

                Section {
                    Toggle("Quiet hours", isOn: saving($quiet, "quiet") { $0 })
                    if quiet {
                        Picker("From", selection: saving($quietFrom, "quiet_from") { $0 }) {
                            ForEach(0..<24, id: \.self) { Text(Self.hour($0)).tag($0) }
                        }
                        Picker("Until", selection: saving($quietTo, "quiet_to") { $0 }) {
                            ForEach(0..<24, id: \.self) { Text(Self.hour($0)).tag($0) }
                        }
                    }
                    Picker("Morning summary", selection: saving($morning, "morning") { $0 < 0 ? (NSNull() as Any) : ($0 as Any) }) {
                        Text("Off").tag(-1)
                        ForEach(5..<13, id: \.self) { Text(Self.hour($0)).tag($0) }
                    }
                } header: { Text("When") } footer: {
                    Text("Melbourne time. Alerts during quiet hours wait and arrive together when they end. The morning summary lists what arrives today.")
                }

                Section {
                    Button("Send a test alert") { Task { await test() } }.disabled(!howlReady)
                } footer: {
                    Text("Mute one parcel, or change these on the web, in Paws > Parcels.")
                }

                if let note {
                    Section { Text(note).foregroundStyle(.secondary) }
                }
            }
        }
        .navigationTitle("Parcel alerts")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
    }

    static func hour(_ h: Int) -> String { "\(h % 12 == 0 ? 12 : h % 12) \(h < 12 ? "AM" : "PM")" }

    /// A binding that saves the setting to Paws whenever it is changed by hand.
    private func saving<T>(_ value: Binding<T>, _ key: String, _ toJSON: @escaping (T) -> Any) -> Binding<T> {
        Binding(get: { value.wrappedValue }, set: { new in
            value.wrappedValue = new
            Task { await save([key: toJSON(new)]) }
        })
    }

    private func load() async {
        guard let link = session.link else { return }
        do {
            let data = try await APIClient(link: link).request("GET", "hub/parcels/settings")
            guard let obj = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let s = obj["settings"] as? [String: Any] else { throw URLError(.cannotParseResponse) }
            apply(s)
            howlReady = obj["dogear"] as? Bool ?? false
            if let list = obj["sounds"] as? [[String: Any]] {
                let parsed = list.compactMap { d -> ParcelChoice? in
                    guard let id = d["id"] as? String, let name = d["name"] as? String else { return nil }
                    return ParcelChoice(id: id, name: name)
                }
                if !parsed.isEmpty { sounds = parsed }
            }
            failure = nil
            loaded = true
        } catch {
            failure = "Couldn't load the Parcels settings: \(error.localizedDescription)"
        }
    }

    private func apply(_ s: [String: Any]) {
        notify = s["notify"] as? String ?? "key"
        dogear = s["dogear"] as? Bool ?? true
        sound = s["sound"] as? String ?? ""
        soundDelivered = s["sound_delivered"] as? String ?? ""
        urgent = s["urgent"] as? Bool ?? true
        etaChange = s["eta_change"] as? Bool ?? true
        morning = s["morning"] as? Int ?? -1
        quiet = s["quiet"] as? Bool ?? true
        quietFrom = s["quiet_from"] as? Int ?? 22
        quietTo = s["quiet_to"] as? Int ?? 8
    }

    private func save(_ change: [String: Any]) async {
        guard let link = session.link else { return }
        do {
            _ = try await APIClient(link: link).request("PUT", "hub/parcels/settings", json: change)
            note = nil
        } catch {
            note = "Not saved: \(error.localizedDescription)"
        }
    }

    private func test() async {
        guard let link = session.link else { return }
        do {
            let data = try await APIClient(link: link).request("POST", "hub/parcels/test", json: [:] as [String: Any])
            let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
            let sent = (obj?["result"] as? [String: Any])?["sent"] as? Bool ?? false
            note = sent ? "Test sent. It should arrive in a moment." : "Howl didn't send the test."
        } catch {
            note = "Test failed: \(error.localizedDescription)"
        }
    }
}
