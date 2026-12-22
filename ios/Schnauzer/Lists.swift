import SwiftUI

struct StacksView: View {
    let status: Status

    var body: some View {
        ForEach(status.report?.hosts ?? []) { host in
            Section {
                if host.stacks.isEmpty { Text("No stacks in the last report.").foregroundStyle(.secondary) }
                ForEach(host.stacks) { stack in
                    if stack.containers.isEmpty { LabeledContent(stack.name, value: "No containers") }
                    ForEach(stack.containers) { ContainerRow(container: $0, stack: stack.name) }
                }
            } header: {
                Text(host.name)
            } footer: {
                if !host.containers.isEmpty {
                    Text("\(host.containers.filter { $0.state == "running" }.count) of \(Words.count(host.containers.count, "container")) running")
                }
            }
        }
        let checks = status.report?.checks ?? []
        if !checks.isEmpty {
            Section("App checks") {
                ForEach(checks.sorted { ($0.state == "up" ? 1 : 0, $0.name.lowercased()) < ($1.state == "up" ? 1 : 0, $1.name.lowercased()) }) { check in
                    Row(title: check.name, detail: check.uptime.map { "\($0.formatted())% up in 24 hours" }, words: check.words,
                        symbol: check.state == "up" ? "checkmark" : check.state == "down" ? "exclamationmark.triangle.fill" : "clock",
                        color: check.state == "up" ? .good : check.state == "down" ? .bad : .secondary)
                }
            }
        }
    }
}

struct ContainerRow: View {
    let container: Container
    let stack: String

    var body: some View {
        let detail = [container.name == stack ? nil : stack,
                      container.deployed.map { "Deployed \(Words.ago(Date(timeIntervalSince1970: $0)))" }].compactMap { $0 }.joined(separator: " · ")
        let look: (String, Color) = switch container.look {
        case .good: ("checkmark", .good)
        case .waiting: ("clock", .warn)
        case .stopped: ("xmark", .secondary)
        case .bad: ("exclamationmark.triangle.fill", .bad)
        }
        Row(title: container.name, detail: detail.isEmpty ? nil : detail, words: container.words, symbol: look.0, color: look.1)
    }
}

struct Row: View {
    let title: String
    let detail: String?
    let words: String
    let symbol: String
    let color: Color

    var body: some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                if let detail { Text(detail).font(.footnote).foregroundStyle(.secondary) }
            }
            Spacer()
            Image(systemName: symbol).foregroundStyle(color).accessibilityHidden(true)
            Text(words).font(.subheadline)
        }
        .accessibilityElement(children: .combine)
    }
}

struct DownloadsView: View {
    let status: Status

    var body: some View {
        if let d = status.report?.downloads {
            let items = Int(d.items ?? 0)
            Section {
                VStack(alignment: .leading, spacing: 4) {
                    Text(d.paused ? "Paused" : items == 0 ? "Nothing downloading" : Words.bytes(d.speed) + "/s").font(.title.bold()).monospacedDigit()
                    if items > 0 { Text("\(Words.count(items, "item")) in the queue").foregroundStyle(.secondary) }
                }
                if items > 0, !d.paused, let left = d.left, left > 0 { LabeledContent("Time left", value: Words.span(left)) }
            } footer: {
                Text(status.isOffline ? "From SABnzbd, before home went offline." : "From SABnzbd.")
            }
        } else {
            Text("SABnzbd wasn’t in the last report.").foregroundStyle(.secondary)
        }
    }
}

struct ActivityView: View {
    let status: Status

    var body: some View {
        if status.events.isEmpty {
            Text("Nothing yet. Problems and fixes show up here.").foregroundStyle(.secondary)
        }
        ForEach(Array(status.events.enumerated()), id: \.offset) { _, event in
            let fixed = event.kind == "cleared"
            HStack(alignment: .firstTextBaseline) {
                Image(systemName: fixed ? "checkmark" : "exclamationmark.triangle.fill").foregroundStyle(fixed ? Color.good : Color.bad).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(event.title)
                    if !event.text.isEmpty { Text(event.text).font(.footnote).foregroundStyle(.secondary) }
                    Text(Date(timeIntervalSince1970: event.at / 1000).formatted(.dateTime.weekday().day().month().hour().minute())).font(.footnote).foregroundStyle(.secondary)
                }
            }
            .accessibilityElement(children: .combine)
        }
    }
}
