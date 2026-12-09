import SwiftUI

struct TranslationAdminView: View {
    @EnvironmentObject private var model: AppModel
    @State private var snapshot: TranslationAdminSnapshot?
    @State private var loading = false
    @State private var retrying: Int?
    @State private var error: String?
    @State private var notice: String?

    var body: some View {
        VStack(spacing: 16) {
            BrandCard(title: "Translation operations", icon: "character.book.closed") {
                VStack(alignment: .leading, spacing: 10) {
                    Text("What is translated, what is waiting, and why.").font(.headline)
                    Text("Translation and source preparation run locally. Free OpenRouter capacity is reserved for priority explanations and briefing synthesis.").font(.subheadline).foregroundStyle(.secondary)
                    Button { Task { await load() } } label: { Label(loading ? "Checking…" : "Refresh", systemImage: "arrow.clockwise") }.disabled(loading)
                    if let error { Text(error).font(.footnote).foregroundStyle(.red).accessibilityLabel("Translation error: \(error)") }
                    if let notice { Text(notice).font(.footnote).foregroundStyle(.secondary) }
                }
            }
            if loading && snapshot == nil { ProgressView("Loading translations") }
            if let data = snapshot {
                BrandCard(title: "Private translation service", icon: "server.rack") {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("\(data.runtime.provider) · \(data.runtime.model)").font(.headline)
                        Text(data.service.status.replacingOccurrences(of: "_", with: " ").capitalized).font(.subheadline.weight(.semibold))
                        Text(data.service.reason ?? data.runtime.reason ?? "\(data.service.supported_languages.count) installed languages. No external inference fallback.").font(.footnote).foregroundStyle(.secondary)
                        Text("Hosting costs still apply.").font(.caption).foregroundStyle(.secondary)
                    }
                }
                BrandCard(title: "Current 48-hour source window", icon: "chart.bar") {
                    VStack(spacing: 8) {
                        metric("Eligible", data.totals.eligible)
                        metric("Cached", data.totals.cached)
                        metric("Pending", data.totals.pending)
                        metric("Retrying", data.totals.retrying)
                        metric("Unsupported", data.totals.unsupported)
                        Text("Retrying and unsupported items are included in pending work. Cached translations match their source.").font(.caption).foregroundStyle(.secondary)
                        ProgressView(value: Double(data.usage.request_count), total: Double(max(1, data.runtime.limits.daily_request_limit))) { Text("Daily batches: \(data.usage.request_count) / \(data.runtime.limits.daily_request_limit)").font(.caption) }
                        ProgressView(value: Double(data.usage.input_characters), total: Double(max(1, data.runtime.limits.daily_character_limit))) { Text("Daily source work: \(data.usage.input_characters) / \(data.runtime.limits.daily_character_limit)").font(.caption) }
                    }
                }
                BrandCard(title: "Pending items and explanations", icon: "clock") {
                    VStack(alignment: .leading, spacing: 14) {
                        if data.queue.isEmpty { Text("No pending items in the current sample.").font(.subheadline).foregroundStyle(.secondary) }
                        ForEach(data.queue) { item in
                            VStack(alignment: .leading, spacing: 6) {
                                Text("#\(item.item_id) · \(item.source_language.uppercased()) → \(item.target_language.uppercased())").font(.caption).foregroundStyle(.secondary)
                                Text(item.title).font(.subheadline.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
                                Text(item.reason ?? item.reason_code?.replacingOccurrences(of: "_", with: " ") ?? item.status).font(.footnote).foregroundStyle(.secondary)
                                Text("\(item.attempts) attempts · Next: \(item.next_attempt_at ?? "Worker schedule")").font(.caption2).foregroundStyle(.secondary)
                                Button { Task { await retry(item) } } label: { Label(retrying == item.item_id ? "Queuing…" : "Retry", systemImage: "arrow.counterclockwise") }
                                    .disabled(retrying != nil || !data.runtime.available || item.status == "unsupported" || item.reason_code == "unsupported_language")
                            }
                            Divider()
                        }
                    }
                }
            }
        }
        .task { if snapshot == nil { await load() } }
    }

    private func metric(_ label: String, _ count: Int) -> some View {
        HStack { Text(label).font(.subheadline); Spacer(); Text(count, format: .number).font(.headline.monospacedDigit()) }
    }
    @MainActor private func load() async {
        loading = true
        defer { loading = false }
        do { snapshot = try await model.api.fetchTranslationAdminStatus(); error = nil }
        catch { if !Task.isCancelled { self.error = error.localizedDescription } }
    }
    @MainActor private func retry(_ item: TranslationAdminSnapshot.QueueItem) async {
        retrying = item.item_id
        defer { retrying = nil }
        do {
            let queued = try await model.api.retryAdminTranslation(itemID: item.item_id, target: item.target_language)
            await load()
            notice = queued ? "Retry queued within the normal work budget." : "No eligible pending work to retry."
        } catch { self.error = error.localizedDescription }
    }
}
