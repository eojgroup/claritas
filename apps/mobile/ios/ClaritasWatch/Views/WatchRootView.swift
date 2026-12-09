import Foundation
import SwiftUI
import Charts
import ImageIO

private enum WatchPulseFocus: Hashable {
    case overview
    case markets
    case weather

    var title: String {
        switch self {
        case .overview: return "Scoped pulse"
        case .markets: return "Market pulse"
        case .weather: return "Weather pulse"
        }
    }

    var icon: String {
        switch self {
        case .overview: return "waveform.path.ecg"
        case .markets: return "chart.line.uptrend.xyaxis"
        case .weather: return "cloud.sun"
        }
    }

    var phoneDestination: String {
        switch self {
        case .overview: return "dashboard"
        case .markets: return "markets"
        case .weather: return "weather"
        }
    }
}

struct WatchRootView: View {
    private enum Page: Hashable {
        case briefing
        case news
        case social
        case pulse
        case map
        case transport
    }

    @EnvironmentObject private var model: WatchAppModel
    @State private var page: Page = .map
    @State private var pulseFocus: WatchPulseFocus = .overview

    var body: some View {
        Group {
            if !model.hasSession {
                WatchPairingView()
            } else if !model.hasPaidAccess {
                ScrollView {
                    VStack(spacing: 12) {
                        Image(systemName: "lock.shield").font(.title2).foregroundStyle(WatchPalette.orange)
                        Text("Claritas access").font(.headline)
                        if case .refreshing = model.connectionState {
                            ProgressView("Checking license…")
                        } else {
                            Text(model.accessError ?? "Ask your Claritas administrator to assign a license to this account, then refresh access.")
                                .font(.footnote).multilineTextAlignment(.center)
                            Button("Continue on iPhone") { model.openOnPhone("profile") }
                            Button("Refresh access") { Task { await model.refresh() } }
                        }
                    }.padding()
                }
            } else {
                TabView(selection: $page) {
                    WatchSignalGlanceView().tag(Page.map)
                    WatchBriefingView().tag(Page.briefing)
                }
                .tabViewStyle(.verticalPage)
            }
        }
        .tint(WatchPalette.orange)
        .task {
            await model.bootstrap()
        }
        .task(id: "\(page)|\(pulseFocus)|\(model.selectedCountry ?? "global")|\(model.hasSession)") {
            guard model.hasSession else { return }
            switch page {
            case .social: await model.loadOptionalContext("social")
            case .transport: await model.loadOptionalContext("transport")
            case .pulse:
                if pulseFocus == .weather { await model.loadOptionalContext("weather") }
                if pulseFocus == .markets { await model.loadOptionalContext("markets") }
            default: break
            }
        }
        .onOpenURL { url in
            openWidgetURL(url)
        }
        .alert("Continue on iPhone", isPresented: Binding(
            get: { model.phoneHandoffMessage != nil },
            set: { if !$0 { model.phoneHandoffMessage = nil } }
        )) {
            Button("OK", role: .cancel) { model.phoneHandoffMessage = nil }
        } message: {
            Text(model.phoneHandoffMessage ?? "")
        }
    }

    private func openWidgetURL(_ url: URL) {
        guard url.scheme?.lowercased() == "claritas",
              url.host?.lowercased() == "widget",
              let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
              let domain = components.queryItems?
                .first(where: { $0.name == "domain" })?
                .value?
                .lowercased(),
              ["overview", "news", "markets", "weather", "transport"].contains(domain)
        else { return }

        let rawCountry = components.queryItems?
            .first(where: { $0.name == "country" })?
            .value?
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .uppercased()
        guard rawCountry == "GLOBAL"
                || rawCountry?.range(of: "^[A-Z]{2}$", options: .regularExpression) != nil
        else { return }

        model.overviewTopic = ["markets", "weather", "transport"].contains(domain) ? domain : nil
        page = .map

        Task {
            await model.selectCountry(rawCountry)
            await model.refreshOverview()
        }
    }
}

/// Evidence stays attached to the place being explored on the Watch map.
private struct WatchEventContextView: View {
    @EnvironmentObject private var model: WatchAppModel
    var country: String?
    var region: WatchMapRegion

    private var events: [IntelligenceEvent] {
        model.intelligenceEvents.filter { event in
            if let country { return event.primary_country_iso2?.uppercased() == country.uppercased() }
            if region == .global { return true }
            if let longitude = event.longitude, let latitude = event.latitude {
                return region.contains(longitude: longitude, latitude: latitude)
            }
            if let iso = event.primary_country_iso2?.uppercased(), let coordinate = WatchCountryCentroids.values[iso] {
                return region.contains(longitude: coordinate.longitude, latitude: coordinate.latitude)
            }
            return false
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            WatchSectionLabel(title: "What’s happening", icon: "dot.radiowaves.left.and.right")
            if events.isEmpty {
                Text(country.map { "No current events loaded for \($0)." } ?? "No current events loaded.")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            } else {
                ForEach(events.prefix(8)) { event in
                    WatchCard {
                        VStack(alignment: .leading, spacing: 5) {
                            HStack {
                                Circle()
                                    .fill(event.severity == .critical ? WatchPalette.negative : event.severity == .high ? WatchPalette.orange : WatchPalette.sage)
                                    .frame(width: 7, height: 7)
                                Text(event.severity.rawValue.uppercased())
                                    .font(.system(size: 8, weight: .bold))
                                Spacer()
                                Text(event.last_activity_time.formatted(date: .omitted, time: .shortened))
                                    .font(.caption2.monospacedDigit())
                            }
                            Text(event.title)
                                .font(.caption.weight(.semibold))
                                .lineLimit(3)
                            if let imagery = event.imagery {
                                WatchEventPreview(path: imagery.preview_url).frame(maxHeight: 76).clipped()
                                Text(imagery.attribution).font(.system(size: 8)).foregroundStyle(.secondary).lineLimit(1)
                            }
                            Text((event.signal_domains ?? [event.origin_domain ?? "news"]).map { $0.replacingOccurrences(of: "_", with: " ").capitalized }.joined(separator: " · "))
                                .font(.system(size: 9)).foregroundStyle(WatchPalette.orange).lineLimit(2)
                            if let disclosure = event.headlineTranslationDisclosure {
                                Text(disclosure).font(.system(size: 8)).foregroundStyle(.secondary)
                            }
                            Text("\(event.location_name ?? event.primary_country_iso2 ?? "Location unresolved") · \(event.evidence_count) linked records")
                                .font(.system(size: 9))
                                .foregroundStyle(.secondary)
                            if event.earth_observation_available {
                                Label("Event imagery available", systemImage: "sensor.tag.radiowaves.forward")
                                    .font(.system(size: 9))
                                    .foregroundStyle(WatchPalette.sage)
                            }
                            NavigationLink {
                                WatchSelectedEventView(event: event)
                            } label: {
                                Label("Read event & sources", systemImage: "arrow.up.right")
                            }.buttonStyle(.bordered).font(.caption2)
                        }
                    }
                }
            }
        }
    }
}

private struct WatchTransportPulseView: View {
    @EnvironmentObject private var model: WatchAppModel
    @State private var selectedCountry: String?

    private var points: [WatchMapPoint] {
        let rankedPoints: [WatchMapPoint] = (model.transport?.countries ?? []).compactMap {
            (country: TransportCountryAggregate) -> WatchMapPoint? in
            guard
                let coordinate = WatchCountryCentroids.values[country.country],
                country.active_count > 0
            else { return nil }
            return WatchMapPoint(
                iso: country.country,
                valueLabel: "\(country.active_count)",
                detail: "\(country.aviation.active) flights · \(country.maritime.active) vessels",
                magnitude: Double(country.active_count),
                longitude: coordinate.longitude,
                latitude: coordinate.latitude,
                rank: 0
            )
        }

        let leadingPoints: [WatchMapPoint] = Array(
            rankedPoints
                .sorted { (left: WatchMapPoint, right: WatchMapPoint) in
                    left.magnitude > right.magnitude
                }
                .prefix(12)
        )

        return leadingPoints.enumerated().map { indexedPoint -> WatchMapPoint in
            let (index, point): (Int, WatchMapPoint) = indexedPoint
            return WatchMapPoint(
                iso: point.iso,
                valueLabel: point.valueLabel,
                detail: point.detail,
                magnitude: point.magnitude,
                longitude: point.longitude,
                latitude: point.latitude,
                rank: index + 1
            )
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        WatchSectionLabel(title: "Transport pulse", icon: "point.topleft.down.to.point.bottomright.curvepath")
                        Spacer()
                        WatchRefreshStatus()
                    }

                    WatchCard {
                        HStack {
                            metric(
                                value: "\(model.transport?.summary.modes.aviation.active ?? 0)",
                                label: "Flights",
                                color: WatchPalette.sage
                            )
                            Divider()
                            metric(
                                value: "\(model.transport?.summary.modes.maritime.active ?? 0)",
                                label: "Vessels",
                                color: WatchPalette.orange
                            )
                            Divider()
                            metric(
                                value: "\(model.transport?.summary.linked_countries ?? 0)",
                                label: "Countries",
                                color: WatchPalette.cream
                            )
                        }
                    }

                    if let takeaway = model.transport?.takeaways?.first {
                        WatchCard {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack {
                                    Image(systemName: takeaway.mode == .aviation ? "airplane" : "ferry.fill")
                                        .foregroundStyle(
                                            takeaway.mode == .aviation
                                                ? WatchPalette.sage
                                                : WatchPalette.orange
                                        )
                                    Text(takeaway.title)
                                        .font(.caption.weight(.semibold))
                                        .lineLimit(1)
                                }
                                Text(takeaway.summary)
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(3)
                            }
                        }
                    }

                    if !points.isEmpty {
                        WatchSignalMap(
                            points: points,
                            region: .global,
                            selectedCountry: $selectedCountry
                        )
                        .frame(height: 108)
                    }

                    if let selected = points.first(where: { $0.iso == selectedCountry }) ?? points.first {
                        WatchCard {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack {
                                    Text(selected.iso)
                                        .font(.headline)
                                    Spacer()
                                    Text("#\(selected.rank)")
                                        .font(.caption2.monospacedDigit())
                                        .foregroundStyle(WatchPalette.orange)
                                }
                                Text(selected.detail)
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                        }
                    }

                    if let route = model.transport?.routes.first {
                        WatchCard {
                            VStack(alignment: .leading, spacing: 4) {
                                Text("LEADING CORRIDOR")
                                    .font(.system(size: 8, weight: .bold))
                                    .tracking(1)
                                    .foregroundStyle(.secondary)
                                HStack {
                                    Image(systemName: route.mode == .aviation ? "airplane" : "ferry.fill")
                                        .foregroundStyle(
                                            route.mode == .aviation
                                                ? WatchPalette.sage
                                                : WatchPalette.orange
                                        )
                                    Text(route.origin_country)
                                        .font(.headline)
                                    Image(systemName: "arrow.right")
                                        .font(.caption2)
                                    Text(route.destination_country)
                                        .font(.headline)
                                    Spacer()
                                    Text("\(route.active_count)")
                                        .font(.caption.monospacedDigit())
                                        .foregroundStyle(.secondary)
                                }
                            }
                        }
                    }

                    HStack {
                        Button {
                            model.openOnPhone(
                                "transport",
                                country: selectedCountry ?? points.first?.iso
                            )
                        } label: {
                            Label("iPhone", systemImage: "iphone")
                        }
                        Button {
                            Task { await model.loadOptionalContext("transport") }
                        } label: {
                            Image(systemName: "arrow.clockwise")
                        }
                        .accessibilityLabel("Refresh transport aggregates")
                    }
                    .buttonStyle(.bordered)
                }
                .padding(.horizontal, 3)
            }
            .navigationTitle("Transport")
            .containerBackground(WatchPalette.navy.gradient, for: .navigation)
        }
        .onChange(of: points.map(\.iso)) { _, countryCodes in
            if let selectedCountry, countryCodes.contains(selectedCountry) { return }
            selectedCountry = countryCodes.first
        }
    }

    private func metric(value: String, label: String, color: Color) -> some View {
        VStack(spacing: 2) {
            Text(value)
                .font(.headline.monospacedDigit())
                .foregroundStyle(color)
            Text(label)
                .font(.system(size: 8))
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
    }
}

private struct WatchSignalGlanceView: View {
    @EnvironmentObject private var model: WatchAppModel
    @State private var layer: WatchMapLayer = .signals
    @State private var region: WatchMapRegion = .global
    @State private var selectedCountry: String?
    @State private var showsRegionalContext = false

    private var points: [WatchMapPoint] {
        if layer == .signals {
            return (model.intelligenceOverview?.countries ?? []).sorted { ($0.attention_score ?? 0) > ($1.attention_score ?? 0) }.enumerated().compactMap { index, country in
                guard let coordinate = WatchCountryCentroids.values[country.country_iso2], region.contains(longitude: coordinate.longitude, latitude: coordinate.latitude) else { return nil }
                return WatchMapPoint(iso: country.country_iso2, valueLabel: "\(country.attention_score ?? 0)/100",
                    detail: "\(country.event_count) updates · \(country.high_priority_count) high priority", magnitude: Double(country.attention_score ?? 0),
                    longitude: coordinate.longitude, latitude: coordinate.latitude, rank: index + 1)
            }
        }
        return WatchMapData.points(layer: layer, region: region, news: model.news, podcasts: model.podcasts,
            weather: model.weather, markets: model.markets, leadership: model.leadership, events: model.intelligenceEvents, transport: model.transport)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        WatchSectionLabel(title: "World overview", icon: "globe.europe.africa.fill")
                        Spacer()
                        NavigationLink { WatchTopicSearch(onApply:{layer = .signals}) } label: { Image(systemName:"magnifyingglass") }.accessibilityLabel("Search developments")
                        WatchRefreshStatus()
                    }

                    HStack(spacing: 6) {
                        NavigationLink {
                            WatchMapLayerSelection(
                                selection: $layer,
                                onSelect: { selectedCountry = nil }
                            )
                        } label: {
                            Label(layer.label, systemImage: "square.3.layers.3d")
                                .font(.caption2.weight(.semibold))
                        }

                        NavigationLink {
                            WatchMapRegionSelection(
                                selection: $region,
                                onSelect: { selectedCountry = nil }
                            )
                        } label: {
                            Label(region.label, systemImage: "scope")
                                .font(.caption2.weight(.semibold))
                        }
                    }
                    .buttonStyle(.bordered)

                    if !model.overviewQuery.isEmpty {
                        HStack { Text(model.overviewQuery).font(.caption2).lineLimit(1); Spacer(); Button { model.overviewQuery = ""; Task { await model.refreshOverview() } } label: { Image(systemName:"xmark.circle") }.accessibilityLabel("Clear topic search") }
                    }
                    WatchSignalMap(
                        points: points,
                        region: region,
                        selectedCountry: $selectedCountry
                    )
                    .frame(height: 118)
                    .onChange(of: selectedCountry) { country in
                        guard country != model.selectedCountry else { return }
                        Task { await model.selectCountry(country ?? "GLOBAL") }
                    }
                    .onChange(of: model.selectedCountry) { selectedCountry = $0 }
                    .onAppear { selectedCountry = model.selectedCountry }

                    if let selected = points.first(where: { $0.iso == selectedCountry }) ?? points.first {
                        WatchCard {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack {
                                    Text(selectedCountry == nil ? "HIGHEST RELEVANCE" : "SELECTED")
                                        .font(.system(size: 8, weight: .bold))
                                        .tracking(1)
                                        .foregroundStyle(WatchPalette.orange)
                                    Spacer()
                                    Text("#\(selected.rank)")
                                        .font(.caption2.monospacedDigit())
                                        .foregroundStyle(.secondary)
                                }
                                HStack(alignment: .firstTextBaseline) {
                                    Text(selected.iso)
                                        .font(.headline)
                                    Spacer()
                                    Text(selected.valueLabel)
                                        .font(.headline.monospacedDigit())
                                        .foregroundStyle(WatchPalette.orange)
                                }
                                Text(selected.detail)
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(2)
                            }
                        }
                    }

                    WatchOverviewPulseCard()
                    Button { showsRegionalContext.toggle() } label: {
                        HStack {
                            Text("Regional context")
                            Spacer()
                            Image(systemName: showsRegionalContext ? "chevron.up" : "chevron.down")
                        }.font(.caption2).frame(minHeight: 44)
                    }.buttonStyle(.bordered)
                    .accessibilityValue(showsRegionalContext ? "Expanded" : "Collapsed")
                    if showsRegionalContext {
                        WatchScopeMarketsGlance(country: selectedCountry)
                        NavigationLink { WatchScopedTransportBrowser(country: selectedCountry) } label: { Label("Transport", systemImage: "ferry") }.font(.caption2)
                        if let selectedCountry { WatchCountryContextView(country: selectedCountry) }
                        Text("Country markers show relevance. Each development brings its sources together.")
                            .font(.system(size: 9)).foregroundStyle(.secondary)
                    }.font(.caption2)

                    HStack {
                        Button {
                            model.openOnPhone(
                                "dashboard",
                                country: selectedCountry ?? points.first?.iso
                            )
                        } label: {
                            Label("iPhone", systemImage: "iphone")
                        }

                        Button {
                            Task { await model.refresh() }
                        } label: {
                            Image(systemName: "arrow.clockwise")
                        }
                        .accessibilityLabel("Refresh signals")

                        Button {
                            selectedCountry = nil
                            region = .global
                        } label: {
                            Image(systemName: "arrow.counterclockwise")
                        }
                        .accessibilityLabel("Reset map")
                    }
                    .buttonStyle(.bordered)
                }
                .padding(.horizontal, 3)
            }
            .task(id: layer) { if layer == .weather { await model.loadOptionalContext("weather") } }
            .navigationTitle("Claritas")
            .containerBackground(WatchPalette.navy.gradient, for: .navigation)
        }
    }
}

private struct WatchMapLayerSelection: View {
    @Binding var selection: WatchMapLayer
    let onSelect: () -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        List {
            ForEach(WatchMapLayer.allCases) { item in
                Button {
                    selection = item
                    onSelect()
                    dismiss()
                } label: {
                    HStack {
                        Text(item.label)
                        Spacer()
                        if selection == item {
                            Image(systemName: "checkmark")
                                .foregroundStyle(WatchPalette.orange)
                        }
                    }
                }
            }
        }
        .navigationTitle("Layer")
    }
}

private struct WatchMapRegionSelection: View {
    @Binding var selection: WatchMapRegion
    let onSelect: () -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        List {
            ForEach(WatchMapRegion.allCases) { item in
                Button {
                    selection = item
                    onSelect()
                    dismiss()
                } label: {
                    HStack {
                        Text(item.label)
                        Spacer()
                        if selection == item {
                            Image(systemName: "checkmark")
                                .foregroundStyle(WatchPalette.orange)
                        }
                    }
                }
            }
        }
        .navigationTitle("Region")
    }
}

private enum WatchMapLayer: String, CaseIterable, Identifiable {
    case signals
    case news
    case weather
    case leadership

    static let allCases: [WatchMapLayer] = [.signals, .weather]
    var id: String { rawValue }
    var label: String {
        switch self {
        case .signals: return "Signals"
        case .news: return "News"
        case .weather: return "Weather"
        case .leadership: return "Leaders"
        }
    }
}

private enum WatchMapRegion: String, CaseIterable, Identifiable {
    case global
    case americas
    case europe
    case africa
    case asia
    case apac
    case oceania

    var id: String { rawValue }
    var label: String {
        switch self {
        case .global: return "Global"
        case .americas: return "Americas"
        case .europe: return "Europe"
        case .africa: return "Africa"
        case .asia: return "Asia"
        case .apac: return "APAC"
        case .oceania: return "Oceania"
        }
    }

    var bounds: (minLon: Double, maxLon: Double, minLat: Double, maxLat: Double) {
        switch self {
        case .global: return (-180, 180, -60, 82)
        case .americas: return (-170, -30, -58, 75)
        case .europe: return (-25, 50, 32, 72)
        case .africa: return (-22, 58, -38, 40)
        case .asia: return (35, 180, -12, 80)
        case .apac: return (65, 180, -52, 60)
        case .oceania: return (105, 180, -52, 8)
        }
    }

    func contains(longitude: Double, latitude: Double) -> Bool {
        let b = bounds
        return longitude >= b.minLon && longitude <= b.maxLon &&
            latitude >= b.minLat && latitude <= b.maxLat
    }
}

private struct WatchMapPoint: Identifiable {
    let iso: String
    let valueLabel: String
    let detail: String
    let magnitude: Double
    let longitude: Double
    let latitude: Double
    let rank: Int
    var id: String { iso }
}

private enum WatchMapData {
    static func points(
        layer: WatchMapLayer,
        region: WatchMapRegion,
        news: [NewsItem],
        podcasts: [PodcastEpisode],
        weather: [CountryWeather],
        markets: [MarketQuote],
        leadership: [CountryLeadership],
        events: [IntelligenceEvent],
        transport: TransportOverview?
    ) -> [WatchMapPoint] {
        var values: [(iso: String, label: String, detail: String, magnitude: Double)] = []
        let newsCounts = Dictionary(grouping: news.flatMap(\.subjectCountries), by: { $0 }).mapValues(\.count)

        switch layer {
        case .news:
            values = newsCounts.map { iso, count in
                (iso, "\(count)", "\(count) mapped \(count == 1 ? "story" : "stories")", Double(count))
            }
        case .weather:
            values = weather.map { row in
                let severity = max(abs((row.temp_c ?? 20) - 20), 1)
                return (
                    row.country.uppercased(),
                    row.temp_c.map { String(format: "%.0f°", $0) } ?? "—",
                    row.weather_main ?? "Current conditions",
                    severity
                )
            }
        case .leadership:
            values = leadership.map { row in
                (
                    row.country.uppercased(),
                    "\(max(row.roles.count, 1))",
                    row.roles.first?.person_name ?? "Leadership record",
                    Double(max(row.roles.count, 1))
                )
            }
        case .signals:
            values = CountryRelevanceResolver.ranked(
                news: news,
                podcasts: podcasts,
                weather: weather,
                marketQuotes: markets,
                events: events,
                transport: transport
            ).map { score in
                return (
                    score.country,
                    "\(Int(score.relevance))/100",
                    "\(score.domainCount) linked \(score.domainCount == 1 ? "domain" : "domains")",
                    score.relevance
                )
            }
        }

        return values.compactMap { item -> WatchMapPoint? in
            guard item.magnitude > 0,
                  let coordinate = WatchCountryCentroids.values[item.iso],
                  region.contains(longitude: coordinate.longitude, latitude: coordinate.latitude) else {
                return nil
            }
            return WatchMapPoint(
                iso: item.iso,
                valueLabel: item.label,
                detail: item.detail,
                magnitude: item.magnitude,
                longitude: coordinate.longitude,
                latitude: coordinate.latitude,
                rank: 0
            )
        }
        .sorted {
            $0.magnitude == $1.magnitude
                ? $0.iso < $1.iso
                : $0.magnitude > $1.magnitude
        }
        .enumerated()
        .map { index, item in
            WatchMapPoint(
                iso: item.iso,
                valueLabel: item.valueLabel,
                detail: item.detail,
                magnitude: item.magnitude,
                longitude: item.longitude,
                latitude: item.latitude,
                rank: index + 1
            )
        }
    }
}

private struct WatchSignalMap: View {
    let points: [WatchMapPoint]
    let region: WatchMapRegion
    @Binding var selectedCountry: String?

    var body: some View {
        GeometryReader { proxy in
            ZStack {
                RoundedRectangle(cornerRadius: 10)
                    .fill(Color.black.opacity(0.34))

                Canvas { context, size in
                    for polygon in WatchWorldGeometry.land {
                        let visiblePolygon = clipped(polygon)
                        guard visiblePolygon.count >= 3 else { continue }
                        var path = Path()
                        for (index, coordinate) in visiblePolygon.enumerated() {
                            let point = project(
                                longitude: coordinate.0,
                                latitude: coordinate.1,
                                size: size
                            )
                            if index == 0 { path.move(to: point) } else { path.addLine(to: point) }
                        }
                        path.closeSubpath()
                        context.fill(path, with: .color(WatchPalette.sage.opacity(0.42)))
                        context.stroke(path, with: .color(WatchPalette.sage.opacity(0.7)), lineWidth: 0.45)
                    }
                }
                .clipShape(RoundedRectangle(cornerRadius: 10))

                ForEach(points.prefix(12)) { point in
                    Button {
                        selectedCountry = selectedCountry == point.iso ? nil : point.iso
                    } label: {
                        let selected = selectedCountry == point.iso
                        ZStack {
                            Circle()
                                .fill(WatchPalette.orange.opacity(0.28))
                                .frame(width: bubbleSize(point) + 6, height: bubbleSize(point) + 6)
                            Circle()
                                .fill(WatchPalette.orange)
                                .overlay(
                                    Circle().stroke(Color.white, lineWidth: selected ? 2 : 0.8)
                                )
                                .frame(width: bubbleSize(point), height: bubbleSize(point))
                        }
                        .frame(width: 28, height: 28)
                        .contentShape(Circle())
                    }
                    .buttonStyle(.plain)
                    .position(
                        project(
                            longitude: point.longitude,
                            latitude: point.latitude,
                            size: proxy.size
                        )
                    )
                    .accessibilityLabel("\(point.iso), rank \(point.rank), \(point.detail)")
                }
            }
        }
    }

    private func project(longitude: Double, latitude: Double, size: CGSize) -> CGPoint {
        let bounds = region.bounds
        let x = (longitude - bounds.minLon) / (bounds.maxLon - bounds.minLon)
        let y = (bounds.maxLat - latitude) / (bounds.maxLat - bounds.minLat)
        return CGPoint(
            x: max(4, min(size.width - 4, x * size.width)),
            y: max(4, min(size.height - 4, y * size.height))
        )
    }

    private func bubbleSize(_ point: WatchMapPoint) -> CGFloat {
        let maximum = max(points.map(\.magnitude).max() ?? 1, 1)
        return 7 + CGFloat(sqrt(point.magnitude / maximum) * 8)
    }

    private func clipped(_ polygon: [(Double, Double)]) -> [(Double, Double)] {
        let bounds = region.bounds
        let minLon = CGFloat(bounds.minLon)
        let maxLon = CGFloat(bounds.maxLon)
        let minLat = CGFloat(bounds.minLat)
        let maxLat = CGFloat(bounds.maxLat)
        var points = polygon.map { CGPoint(x: CGFloat($0.0), y: CGFloat($0.1)) }
        points = clip(
            points,
            inside: { $0.x >= minLon },
            intersection: { start, end in
                let ratio = (minLon - start.x) / (end.x - start.x)
                return CGPoint(x: minLon, y: start.y + ratio * (end.y - start.y))
            }
        )
        points = clip(
            points,
            inside: { $0.x <= maxLon },
            intersection: { start, end in
                let ratio = (maxLon - start.x) / (end.x - start.x)
                return CGPoint(x: maxLon, y: start.y + ratio * (end.y - start.y))
            }
        )
        points = clip(
            points,
            inside: { $0.y >= minLat },
            intersection: { start, end in
                let ratio = (minLat - start.y) / (end.y - start.y)
                return CGPoint(x: start.x + ratio * (end.x - start.x), y: minLat)
            }
        )
        points = clip(
            points,
            inside: { $0.y <= maxLat },
            intersection: { start, end in
                let ratio = (maxLat - start.y) / (end.y - start.y)
                return CGPoint(x: start.x + ratio * (end.x - start.x), y: maxLat)
            }
        )
        return points.map { (Double($0.x), Double($0.y)) }
    }

    private func clip(
        _ input: [CGPoint],
        inside: (CGPoint) -> Bool,
        intersection: (CGPoint, CGPoint) -> CGPoint
    ) -> [CGPoint] {
        guard var start = input.last else { return [] }
        var output: [CGPoint] = []
        for end in input {
            if inside(end) {
                if !inside(start) { output.append(intersection(start, end)) }
                output.append(end)
            } else if inside(start) {
                output.append(intersection(start, end))
            }
            start = end
        }
        return output
    }
}

private enum WatchWorldGeometry {
    static let land: [[(Double, Double)]] = [
        [(-168, 70), (-145, 62), (-130, 52), (-124, 35), (-105, 22), (-82, 8), (-70, 18), (-52, 48), (-62, 68), (-100, 78), (-140, 74)],
        [(-82, 10), (-68, 8), (-50, -5), (-38, -24), (-54, -55), (-73, -48), (-80, -12)],
        [(-18, 36), (5, 58), (30, 70), (58, 62), (88, 74), (145, 68), (178, 52), (154, 28), (118, 4), (101, 18), (72, 20), (54, 8), (42, 30), (24, 34), (10, 42)],
        [(-18, 35), (10, 37), (34, 30), (51, 12), (40, -35), (18, -35), (0, -18), (-12, 8)],
        [(112, -12), (153, -10), (156, -38), (132, -45), (113, -32)],
        [(166, -35), (179, -38), (174, -48), (166, -44)]
    ]
}

private enum WatchCountryCentroids {
    struct Coordinate {
        let latitude: Double
        let longitude: Double
    }

    static let values: [String: Coordinate] = [
        "US": .init(latitude: 37.1, longitude: -95.7), "CA": .init(latitude: 56.1, longitude: -106.3),
        "MX": .init(latitude: 23.6, longitude: -102.5), "BR": .init(latitude: -14.2, longitude: -51.9),
        "AR": .init(latitude: -38.4, longitude: -63.6), "CL": .init(latitude: -35.7, longitude: -71.5),
        "CO": .init(latitude: 4.6, longitude: -74.3), "PE": .init(latitude: -9.2, longitude: -75.0),
        "GB": .init(latitude: 55.4, longitude: -3.4), "FR": .init(latitude: 46.2, longitude: 2.2),
        "DE": .init(latitude: 51.2, longitude: 10.5), "ES": .init(latitude: 40.5, longitude: -3.7),
        "IT": .init(latitude: 41.9, longitude: 12.6), "SE": .init(latitude: 60.1, longitude: 18.6),
        "NO": .init(latitude: 60.5, longitude: 8.5), "PL": .init(latitude: 51.9, longitude: 19.1),
        "UA": .init(latitude: 48.4, longitude: 31.2), "TR": .init(latitude: 39.0, longitude: 35.2),
        "RU": .init(latitude: 61.5, longitude: 105.3), "EG": .init(latitude: 26.8, longitude: 30.8),
        "NG": .init(latitude: 9.1, longitude: 8.7), "ZA": .init(latitude: -30.6, longitude: 22.9),
        "KE": .init(latitude: 0.0, longitude: 37.9), "AE": .init(latitude: 23.4, longitude: 53.8),
        "SA": .init(latitude: 23.9, longitude: 45.1), "IL": .init(latitude: 31.0, longitude: 34.9),
        "IN": .init(latitude: 20.6, longitude: 79.0), "PK": .init(latitude: 30.4, longitude: 69.3),
        "CN": .init(latitude: 35.9, longitude: 104.2), "JP": .init(latitude: 36.2, longitude: 138.3),
        "KR": .init(latitude: 35.9, longitude: 127.8), "VN": .init(latitude: 14.1, longitude: 108.3),
        "TH": .init(latitude: 15.9, longitude: 101.0), "MY": .init(latitude: 4.2, longitude: 102.0),
        "SG": .init(latitude: 1.4, longitude: 103.8), "ID": .init(latitude: -0.8, longitude: 113.9),
        "PH": .init(latitude: 12.9, longitude: 121.8), "AU": .init(latitude: -25.3, longitude: 133.8),
        "NZ": .init(latitude: -40.9, longitude: 174.9)
    ]
}

private struct WatchPairingView: View {
    @EnvironmentObject private var model: WatchAppModel

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                Image(systemName: "globe.europe.africa.fill")
                    .font(.system(size: 34))
                    .foregroundStyle(WatchPalette.orange)
                Text("Claritas")
                    .font(.headline)
                Text("Open Claritas on your paired iPhone and sign in to connect this watch.")
                    .font(.caption)
                    .multilineTextAlignment(.center)
                    .foregroundStyle(.secondary)
                Button {
                    model.requestPhoneSync()
                } label: {
                    Label("Connect", systemImage: "iphone.and.arrow.forward")
                }
                .buttonStyle(.borderedProminent)
            }
            .padding(.horizontal, 8)
        }
    }
}

private struct WatchBriefingView: View {
    @EnvironmentObject private var model: WatchAppModel

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        WatchSectionLabel(title: "Daily brief", icon: "sparkles")
                        Spacer()
                        WatchRefreshStatus()
                    }

                    if let briefing = model.briefing {
                        WatchCard {
                            VStack(alignment: .leading, spacing: 5) {
                                HStack {
                                    Text(briefing.status.uppercased())
                                        .font(.system(size: 8, weight: .bold))
                                        .tracking(1)
                                        .foregroundStyle(WatchPalette.orange)
                                    Spacer()
                                    Text(briefing.updatedDate?.formatted(date: .omitted, time: .shortened) ?? briefing.briefing_date)
                                        .font(.system(size: 8))
                                        .foregroundStyle(.secondary)
                                }
                                Text(briefing.title)
                                    .font(.headline)
                                    .foregroundStyle(WatchPalette.cream)
                                    .lineLimit(2)
                                Text(briefing.update_text)
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(4)
                            }
                        }

                        ForEach(Array(briefing.key_takeaways.prefix(2).enumerated()), id: \.offset) { _, takeaway in
                            HStack(alignment: .top, spacing: 6) {
                                Circle()
                                    .fill(WatchPalette.orange)
                                    .frame(width: 5, height: 5)
                                    .padding(.top, 5)
                                Text(takeaway)
                                    .font(.caption2)
                            }
                        }
                    }

                    if model.briefing == nil {
                        WatchCard {
                            Text("No published briefing yet.")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }

                    WatchCard {
                        HStack {
                            metric(value: "\(model.news.count)", label: "News")
                            Divider()
                            metric(value: "\(model.weather.count)", label: "Weather")
                            Divider()
                            metric(
                                value: String(format: "%+.1f%%", model.marketDirection),
                                label: "Markets"
                            )
                        }
                    }

                    Button {
                        model.openOnPhone("briefing")
                    } label: {
                        Label("Open on iPhone", systemImage: "iphone")
                    }
                }
                .padding(.horizontal, 3)
            }
            .navigationTitle("Briefing")
            .containerBackground(WatchPalette.navy.gradient, for: .navigation)
        }
    }

    private var scheduleCard: some View {
        WatchCard {
            VStack(alignment: .leading, spacing: 8) {
                WatchSectionLabel(title: "Schedule", icon: "clock")
                Text(scheduleSummary)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(WatchPalette.cream)
                Text(lastRunSummary)
                    .font(.caption2)
                    .foregroundStyle(.secondary)

                NavigationLink {
                    WatchBriefingScheduleContent()
                } label: {
                    Label("Edit schedule", systemImage: "clock.badge.checkmark")
                        .font(.caption.weight(.semibold))
                }
            }
        }
    }

    private var scheduleSummary: String {
        guard let schedule = model.briefingSchedule else { return "Schedule not loaded" }
        guard schedule.enabled else { return "Paused" }
        return "\(schedule.scheduled_time) \(schedule.timezone)"
    }

    private var lastRunSummary: String {
        guard let schedule = model.briefingSchedule else { return "Refresh to load schedule" }
        return schedule.last_triggered_at.map { "Last run \($0)" } ?? "Not run yet"
    }

    private var isRefreshing: Bool {
        if case .refreshing = model.connectionState { return true }
        return false
    }

    private func metric(value: String, label: String) -> some View {
        VStack(spacing: 2) {
            Text(value)
                .font(.caption.weight(.bold))
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            Text(label)
                .font(.system(size: 8))
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
    }
}

private struct WatchPulseView: View {
    @EnvironmentObject private var model: WatchAppModel
    let focus: WatchPulseFocus

    private var topMover: MarketQuote? {
        model.markets.max {
            abs($0.percent_change ?? 0) < abs($1.percent_change ?? 0)
        }
    }

    private var priorityWeather: CountryWeather? {
        (model.weatherAlerts.isEmpty ? model.weather : model.weatherAlerts)
            .max { weatherSeverity($0) < weatherSeverity($1) }
    }

    private func weatherSeverity(_ row: CountryWeather) -> Double {
        let temperature = row.temp_c.map { abs($0 - 20) } ?? 0
        let humidity = max(0, (row.humidity ?? 0) - 70) / 2
        let wind = max(0, (row.wind_speed ?? 0) - 8)
        return temperature + humidity + wind
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        WatchSectionLabel(title: focus.title, icon: focus.icon)
                        Spacer()
                        WatchRefreshStatus()
                    }

                    if focus == .overview {
                        WatchCard {
                            HStack {
                                Text("\(model.criticalSignalCount)")
                                    .font(.title2.weight(.bold))
                                    .monospacedDigit()
                                    .foregroundStyle(
                                        model.criticalSignalCount > 0
                                            ? WatchPalette.negative
                                            : WatchPalette.sage
                                    )
                                VStack(alignment: .leading, spacing: 1) {
                                    Text("threshold signals")
                                        .font(.caption.weight(.semibold))
                                    Text(model.selectedCountry ?? "Global scope")
                                        .font(.caption2)
                                        .foregroundStyle(.secondary)
                                }
                            }
                        }
                    }

                    if focus == .overview, let headline = model.news.first {
                        pulseCard(
                            label: "Headline",
                            icon: "newspaper",
                            title: headline.presentationTitle,
                            detail: [
                                headline.importanceTierLabel,
                                headline.primaryCategoryLabel,
                                headline.translationDisclosure,
                                headline.country_iso2?.uppercased(),
                                headline.source_name
                            ].compactMap { $0 }.joined(separator: " · "),
                            tone: WatchPalette.orange
                        )
                    }

                    if focus != .markets, let weather = priorityWeather {
                        pulseCard(
                            label: "Weather",
                            icon: "cloud.sun",
                            title: "\(weather.country.uppercased()) · \(weather.temp_c.map { String(format: "%.0f°", $0) } ?? "—")",
                            detail: weather.weather_desc ?? weather.weather_main ?? "Current conditions",
                            tone: WatchPalette.sage
                        )
                    }

                    if focus != .weather, let mover = topMover {
                        pulseCard(
                            label: "Market",
                            icon: "chart.line.uptrend.xyaxis",
                            title: "\(mover.symbol) · \(mover.percent_change.map { String(format: "%+.1f%%", $0) } ?? "—")",
                            detail: mover.company_name ?? mover.exchange ?? "Tracked instrument",
                            tone: (mover.percent_change ?? 0) >= 0
                                ? WatchPalette.sage
                                : WatchPalette.negative
                        )
                    }

                    if focus == .markets, topMover == nil {
                        unavailableCard("No market quote is available for this country scope.")
                    } else if focus == .weather, priorityWeather == nil {
                        unavailableCard("No weather observation is available for this country scope.")
                    } else if focus == .overview,
                              model.news.isEmpty,
                              topMover == nil,
                              priorityWeather == nil {
                        unavailableCard("No current overview data is available for this country scope.")
                    }

                    Button {
                        model.openOnPhone(
                            focus.phoneDestination,
                            country: model.selectedCountry
                        )
                    } label: {
                        Label("Continue on iPhone", systemImage: "iphone")
                    }
                    .buttonStyle(.bordered)
                }
                .padding(.horizontal, 3)
            }
            .navigationTitle("Pulse")
            .containerBackground(WatchPalette.navy.gradient, for: .navigation)
        }
    }

    private func unavailableCard(_ message: String) -> some View {
        WatchCard {
            Text(message)
                .font(.caption)
                .foregroundStyle(.secondary)
        }
    }

    private func pulseCard(
        label: String,
        icon: String,
        title: String,
        detail: String,
        tone: Color
    ) -> some View {
        WatchCard {
            VStack(alignment: .leading, spacing: 4) {
                Label(label.uppercased(), systemImage: icon)
                    .font(.system(size: 8, weight: .bold))
                    .tracking(0.8)
                    .foregroundStyle(tone)
                Text(title)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(WatchPalette.cream)
                    .lineLimit(2)
                if !detail.isEmpty {
                    Text(detail)
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            }
        }
    }
}

private struct WatchBriefingScheduleView: View {
    var body: some View {
        NavigationStack {
            WatchBriefingScheduleContent()
        }
    }
}

private struct WatchBriefingScheduleContent: View {
    @EnvironmentObject private var model: WatchAppModel
    @State private var enabled = true
    @State private var scheduledTime = WatchBriefingScheduleContent.dateFromScheduleTime("07:00")
    @State private var timezone = TimeZone.current.identifier

    var body: some View {
        List {
            Section {
                Toggle("Enabled", isOn: $enabled)

                DatePicker(
                    "Time",
                    selection: $scheduledTime,
                    displayedComponents: .hourAndMinute
                )

                Picker("Timezone", selection: $timezone) {
                    ForEach(DailyBriefingScheduleOptions.timezoneOptions(including: timezone), id: \.self) { timezone in
                        Text(timezone).tag(timezone)
                    }
                }

                if let schedule = model.briefingSchedule {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Current")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                        Text("\(schedule.scheduled_time) \(schedule.timezone)")
                            .font(.caption.weight(.semibold))
                        Text(schedule.last_triggered_at.map { "Last run \($0)" } ?? "Not run yet")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                }

                if let error = model.briefingScheduleError {
                    Text(error)
                        .font(.caption2)
                        .foregroundStyle(WatchPalette.negative)
                }

                Button {
                    save()
                } label: {
                    Label(
                        model.isSavingBriefingSchedule ? "Saving" : "Save",
                        systemImage: "clock.badge.checkmark"
                    )
                }
                .disabled(model.isSavingBriefingSchedule)
            } header: {
                WatchSectionLabel(title: "Briefing time", icon: "clock")
            }
        }
        .navigationTitle("Schedule")
        .containerBackground(WatchPalette.navy.gradient, for: .navigation)
        .task {
            await model.loadOptionalContext("schedule")
            apply(model.briefingSchedule)
        }
        .onChange(of: model.briefingSchedule?.updated_at) {
            apply(model.briefingSchedule)
        }
    }

    private func apply(_ schedule: DailyBriefingSchedule?) {
        guard let schedule else { return }
        enabled = schedule.enabled
        scheduledTime = Self.dateFromScheduleTime(schedule.scheduled_time)
        timezone = schedule.timezone.isEmpty ? TimeZone.current.identifier : schedule.timezone
    }

    private func save() {
        let cleanTimezone = timezone.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanTimezone.isEmpty else { return }
        Task {
            await model.updateDailyBriefingSchedule(
                enabled: enabled,
                scheduledTime: Self.scheduleTimeString(from: scheduledTime),
                timezone: cleanTimezone
            )
        }
    }

    private static func dateFromScheduleTime(_ value: String) -> Date {
        let parts = value.split(separator: ":")
        let hour = parts.first.flatMap { Int($0) } ?? 7
        let minute = parts.dropFirst().first.flatMap { Int($0) } ?? 0
        var components = Calendar.current.dateComponents([.year, .month, .day], from: Date())
        components.hour = max(0, min(hour, 23))
        components.minute = max(0, min(minute, 59))
        components.second = 0
        return Calendar.current.date(from: components) ?? Date()
    }

    private static func scheduleTimeString(from date: Date) -> String {
        let components = Calendar.current.dateComponents([.hour, .minute], from: date)
        return String(format: "%02d:%02d", components.hour ?? 7, components.minute ?? 0)
    }
}

private struct WatchNewsView: View {
    @EnvironmentObject private var model: WatchAppModel

    var body: some View {
        NavigationStack {
            List {
                Section {
                    NavigationLink {
                        WatchNewsCategorySelection()
                    } label: {
                        HStack {
                            Label("Category", systemImage: "line.3.horizontal.decrease.circle")
                            Spacer()
                            Text(NewsCategoryCatalog.label(for: model.selectedNewsCategory))
                                .foregroundStyle(WatchPalette.orange)
                                .lineLimit(1)
                        }
                        .font(.caption2.weight(.semibold))
                    }
                }
                Section {
                    Text("\(min(model.selectedCategoryNews.count, 3)) of \(model.selectedCategoryNews.count) loaded stories")
                        .font(.caption2)
                        .foregroundStyle(WatchPalette.sage)
                    watchNewsEmptyState
                    ForEach(model.selectedCategoryNews.prefix(3)) { item in
                        VStack(alignment: .leading, spacing: 4) {
                            HStack(spacing: 5) {
                                if let tier = item.importanceTierLabel {
                                    Text(tier.uppercased())
                                        .font(.system(size: 8, weight: .bold))
                                        .foregroundStyle(
                                            item.importance?.is_fallback == true
                                                ? Color.secondary
                                                : WatchPalette.orange
                                        )
                                }
                                Text(item.primaryCategoryLabel.uppercased())
                                    .font(.system(size: 8, weight: .bold))
                                    .foregroundStyle(WatchPalette.sage)
                                    .lineLimit(1)
                            }
                            Text(item.presentationTitle)
                                .font(.caption.weight(.semibold))
                                .lineLimit(3)
                            if let reason = item.primaryImportanceReason {
                                Text(reason)
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(2)
                            }
                            if !item.presentationTags.isEmpty {
                                Text(item.presentationTags.map(\.label).joined(separator: " · "))
                                    .font(.system(size: 8, weight: .semibold))
                                    .foregroundStyle(WatchPalette.orange)
                                    .lineLimit(1)
                            }
                            if let disclosure = item.translationDisclosure {
                                Text(disclosure)
                                    .font(.caption2.weight(.semibold))
                                    .foregroundStyle(WatchPalette.orange)
                            }
                            HStack {
                                Text(item.publisher ?? item.source_name ?? "News")
                                Spacer()
                                if let country = item.country_iso2 {
                                    Text(country.uppercased())
                                }
                            }
                            .font(.caption2)
                            .foregroundStyle(WatchPalette.sage)
                            Text(item.chronologyDisplayText)
                                .font(.caption2.monospacedDigit())
                                .foregroundStyle(.secondary)
                                .fixedSize(horizontal: false, vertical: true)
                            Button {
                                model.openOnPhone(
                                    "news",
                                    country: model.selectedCountry ?? item.country_iso2,
                                    newsID: item.id,
                                    category: model.selectedNewsCategory
                                )
                            } label: {
                                Label("Open on iPhone", systemImage: "iphone")
                            }
                            .buttonStyle(.bordered)
                            .font(.caption2)
                            .accessibilityLabel(
                                "Open \(item.presentationTitle) on iPhone. \(item.priorityAccessibilitySummary)"
                            )
                        }
                    }
                } header: {
                    HStack {
                        WatchSectionLabel(
                            title: model.selectedCountry.map { "Latest in \($0)" } ?? "Latest reporting",
                            icon: "newspaper"
                        )
                        Spacer()
                        WatchRefreshStatus()
                    }
                }
            }
            .navigationTitle("News")
            .containerBackground(WatchPalette.navy.gradient, for: .navigation)
            .refreshable { await model.refresh() }
        }
    }

    @ViewBuilder
    private var watchNewsEmptyState: some View {
        if model.selectedCategoryNews.isEmpty {
            if model.isRefreshingNews {
                HStack(spacing: 7) {
                    ProgressView()
                    Text("Loading latest stories…")
                }
                .font(.caption2)
            } else if let error = model.newsLoadError, !error.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Label("News update failed", systemImage: "exclamationmark.triangle")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(WatchPalette.negative)
                    Text(error)
                        .font(.system(size: 9))
                        .foregroundStyle(.secondary)
                        .lineLimit(3)
                    Button("Retry") {
                        Task { await model.refresh() }
                    }
                    .buttonStyle(.bordered)
                    .font(.caption2)
                }
            } else {
                Text(
                    model.selectedCountry.map {
                        "No recent stories for \($0) in this category."
                    } ?? "No recent stories in this category."
                )
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
        }
    }
}

private struct WatchNewsCategorySelection: View {
    @EnvironmentObject private var model: WatchAppModel
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        List {
            ForEach(model.newsCategoryOptions) { category in
                Button {
                    dismiss()
                    Task { await model.selectNewsCategory(category.code) }
                } label: {
                    HStack {
                        Text(category.label)
                        Spacer()
                        if let count = category.count {
                            Text("\(count)")
                                .font(.caption2.monospacedDigit())
                                .foregroundStyle(.secondary)
                        }
                        if model.selectedNewsCategory == category.code {
                            Image(systemName: "checkmark")
                                .foregroundStyle(WatchPalette.orange)
                        }
                    }
                }
                .disabled(category.isKnownEmpty)
                .accessibilityLabel("\(category.label) news")
                .accessibilityValue(
                    "\(model.selectedNewsCategory == category.code ? "Selected" : "Not selected")"
                    + (category.count.map { ", \($0) stories" } ?? "")
                )
            }
        }
        .navigationTitle("Category")
    }
}

private struct WatchPodcastsView: View {
    @EnvironmentObject private var model: WatchAppModel
    private var podcastSummary: PodcastIntelligenceSummary {
        PodcastIntelligenceSummary.make(from: model.podcasts)
    }

    var body: some View {
        NavigationStack {
            List {
                if !model.podcasts.isEmpty {
                    Section {
                        VStack(alignment: .leading, spacing: 7) {
                            Text(podcastSummary.conclusions)
                                .font(.caption2)
                                .foregroundStyle(WatchPalette.cream)
                                .lineLimit(7)
                            HStack {
                                Label("\(podcastSummary.signals)", systemImage: "waveform")
                                Spacer()
                                Label("\(podcastSummary.elevatedRisks)", systemImage: "exclamationmark.triangle")
                            }
                            .font(.system(size: 9, weight: .semibold))
                            .foregroundStyle(
                                podcastSummary.elevatedRisks > 0
                                    ? WatchPalette.negative
                                    : WatchPalette.sage
                            )
                        }
                    } header: {
                        WatchSectionLabel(title: "Conclusions", icon: "lightbulb.max")
                    }
                }

                Section {
                    if model.podcasts.isEmpty {
                        Text("No podcast intelligence")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    ForEach(model.podcasts.prefix(8)) { episode in
                        NavigationLink {
                            WatchPodcastDetailView(episode: episode)
                        } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(episode.title)
                                    .font(.caption.weight(.semibold))
                                    .lineLimit(3)
                                HStack {
                                    Text(episode.feed_title)
                                        .lineLimit(1)
                                    Spacer()
                                    Text("\(episode.signals.count)")
                                }
                                .font(.caption2)
                                .foregroundStyle(WatchPalette.sage)
                            }
                        }
                    }
                } header: {
                    WatchSectionLabel(title: "Episode evidence", icon: "mic.fill")
                }
            }
            .navigationTitle("Podcasts")
            .containerBackground(WatchPalette.navy.gradient, for: .navigation)
        }
    }
}

private struct WatchPodcastDetailView: View {
    @EnvironmentObject private var model: WatchAppModel
    let episode: PodcastEpisode

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                Text(episode.feed_title)
                    .font(.caption2)
                    .foregroundStyle(WatchPalette.sage)
                Text(episode.title)
                    .font(.headline)
                    .foregroundStyle(WatchPalette.cream)

                if let summary = episode.summary {
                    Text(summary)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(6)
                }

                ForEach(Array(episode.linked_events.prefix(2))) { link in
                    Button("Investigate on iPhone") {
                        model.openOnPhone("intelligence", country: link.country_iso2, eventID: link.id)
                    }
                    .font(.caption2)
                    .buttonStyle(.bordered)
                }
                ForEach(episode.signals.prefix(3)) { signal in
                    WatchCard {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(signal.type.uppercased())
                                .font(.system(size: 8, weight: .semibold))
                                .foregroundStyle(signal.type == "risk" ? WatchPalette.negative : WatchPalette.orange)
                            Text(signal.title)
                                .font(.caption.weight(.semibold))
                            if let summary = signal.summary {
                                Text(summary)
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(4)
                            }
                        }
                    }
                }

                ForEach(episode.evidence.prefix(2)) { evidence in
                    VStack(alignment: .leading, spacing: 3) {
                        Text(
                            [evidence.timestampLabel, evidence.speaker]
                                .compactMap { $0 }
                                .joined(separator: " · ")
                        )
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(WatchPalette.sage)
                        Text(evidence.text)
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .lineLimit(5)
                    }
                }

                ForEach(episode.external_links.prefix(2)) { link in
                    if let url = link.resolvedURL {
                        Link(destination: url) {
                            Label(link.label, systemImage: "arrow.up.right")
                                .font(.caption.weight(.semibold))
                        }
                    }
                }
            }
            .padding(.horizontal, 3)
        }
        .navigationTitle("Evidence")
        .containerBackground(WatchPalette.navy.gradient, for: .navigation)
    }
}

private struct WatchMarketsView: View {
    @EnvironmentObject private var model: WatchAppModel

    var body: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(
                        model.markets
                            .sorted { abs($0.percent_change ?? 0) > abs($1.percent_change ?? 0) }
                            .prefix(6)
                    ) { quote in
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(quote.symbol)
                                    .font(.caption.weight(.bold))
                                Text(quote.company_name ?? quote.exchange ?? "Market")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(1)
                            }
                            Spacer()
                            VStack(alignment: .trailing, spacing: 2) {
                                Text(quote.price.map { String(format: "%.2f", $0) } ?? "—")
                                    .font(.caption.monospacedDigit())
                                Text(quote.percent_change.map { String(format: "%+.2f%%", $0) } ?? "—")
                                    .font(.caption2.monospacedDigit())
                                    .foregroundStyle(changeColor(quote.percent_change))
                            }
                        }
                    }
                } header: {
                    WatchSectionLabel(title: "Movers & breaches", icon: "chart.line.uptrend.xyaxis")
                }
            }
            .navigationTitle("Markets")
            .containerBackground(WatchPalette.navy.gradient, for: .navigation)
        }
    }

    private func changeColor(_ change: Double?) -> Color {
        guard let change else { return .secondary }
        return change >= 0 ? WatchPalette.sage : WatchPalette.negative
    }
}

private struct WatchWeatherView: View {
    @EnvironmentObject private var model: WatchAppModel

    var body: some View {
        NavigationStack {
            List {
                Section {
                    ForEach((model.weatherAlerts.isEmpty ? model.weather : model.weatherAlerts).prefix(6)) { item in
                        HStack(spacing: 8) {
                            Image(systemName: weatherIcon(item.weather_main))
                                .foregroundStyle(WatchPalette.orange)
                                .frame(width: 18)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(item.country.uppercased())
                                    .font(.caption.weight(.bold))
                                Text(item.weather_desc ?? item.weather_main ?? "Current")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(1)
                            }
                            Spacer()
                            Text(item.temp_c.map { String(format: "%.0f°", $0) } ?? "—")
                                .font(.headline.monospacedDigit())
                        }
                    }
                } header: {
                    WatchSectionLabel(title: "Affected scope", icon: "cloud.sun")
                }
            }
            .navigationTitle("Weather")
            .containerBackground(WatchPalette.navy.gradient, for: .navigation)
        }
    }

    private func weatherIcon(_ condition: String?) -> String {
        switch condition?.lowercased() {
        case let value? where value.contains("rain"): return "cloud.rain.fill"
        case let value? where value.contains("snow"): return "cloud.snow.fill"
        case let value? where value.contains("cloud"): return "cloud.fill"
        case let value? where value.contains("storm"): return "cloud.bolt.rain.fill"
        default: return "sun.max.fill"
        }
    }
}

private struct WatchLeadershipView: View {
    @EnvironmentObject private var model: WatchAppModel

    var body: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(model.leadership.prefix(20)) { country in
                        NavigationLink {
                            List {
                                if let governmentType = country.government_type {
                                    Text(governmentType)
                                        .font(.caption)
                                }
                                ForEach(country.roles) { role in
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(role.roleLabel)
                                            .font(.caption2)
                                            .foregroundStyle(.secondary)
                                        Text(role.person_name)
                                            .font(.caption.weight(.semibold))
                                    }
                                }
                                Text("Wikidata updated \(freshness(country.sourceUpdatedDate))")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                                Text("Retrieved \(freshness(country.retrievedDate))")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                            .navigationTitle(country.country)
                        } label: {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(country.country_name)
                                    .font(.caption.weight(.bold))
                                    .lineLimit(1)
                                Text(country.roles.map(\.person_name).joined(separator: ", "))
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(2)
                            }
                        }
                    }
                } header: {
                    WatchSectionLabel(title: "Leadership", icon: "person.2")
                }
            }
            .navigationTitle("Leaders")
            .containerBackground(WatchPalette.navy.gradient, for: .navigation)
        }
    }

    private func freshness(_ date: Date?) -> String {
        date?.formatted(date: .abbreviated, time: .omitted) ?? "not provided"
    }
}


private struct WatchOverviewPulseCard: View {
    @EnvironmentObject private var model: WatchAppModel

    var body: some View {
        WatchCard {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    WatchSectionLabel(title: "What changed", icon: "chart.bar.xaxis")
                    Spacer()
                    NavigationLink { WatchOverviewFilters() } label: {
                        Image(systemName: "slider.horizontal.3")
                    }
                    .accessibilityLabel("Filter overview")
                }
                Text("\(model.selectedCountry ?? "Worldwide") · \(model.overviewScope.windowLabel)")
                    .font(.caption2).foregroundStyle(.secondary)
                if let overview = model.intelligenceOverview {
                    if !overview.hasUsableData {
                        ProgressView("Preparing overview").font(.caption2)
                    } else {
                        if overview.snapshot?.isStale == true {
                            Label("Last saved overview", systemImage: "clock.arrow.circlepath").font(.caption2).foregroundStyle(.secondary)
                        }
                        Text("\(overview.summary.event_count)\(overview.coverage.truncated ? "+" : "") updated investigations")
                            .font(.caption.weight(.semibold)).monospacedDigit()
                        Text(overview.coverage.comparison_available ? overview.summary.momentumLabel : "Sample capped · comparison unavailable")
                            .font(.system(size: 9)).foregroundStyle(.secondary)
                        sparkline(overview)
                        Text(model.overviewPriority == "all"
                             ? "\(overview.summary.high_priority_count) high priority · \(overview.summary.location_count) locations"
                             : "\(overview.summary.location_count) locations")
                            .font(.system(size: 9)).foregroundStyle(.secondary)
                        ForEach(overview.timeline.prefix(2)) { entry in
                            Divider()
                            NavigationLink {
                                if let event = overview.events.first(where: { $0.id == entry.event_id }) {
                                    WatchSelectedEventView(event: event)
                                } else {
                                    VStack(alignment: .leading, spacing: 8) {
                                        Text(entry.title).font(.headline)
                                        Button("Open on iPhone") { model.openOnPhone("intelligence", country: entry.country_iso2, eventID: entry.event_id) }
                                    }
                                }
                            } label: {
                                VStack(alignment: .leading, spacing: 4) {
                                    Text("Updated \(entry.occurred_at.formatted(date: .omitted, time: .shortened)) · \(entry.severity.capitalized)")
                                        .font(.system(size: 8)).foregroundStyle(.secondary)
                                    if overview.events.first(where: { $0.id == entry.event_id })?.isArchived == true {
                                        Label("Archived investigation", systemImage: "clock.arrow.circlepath")
                                            .font(.system(size: 8)).foregroundStyle(.secondary)
                                    }
                                    Text(entry.title).font(.caption.weight(.semibold)).lineLimit(3)
                                    if let image = entry.imagery {
                                        WatchEventPreview(path: image.preview_url).frame(height: 72).clipped()
                                    }
                                    Text(Array(Set(entry.source_refs.map(\.domain))).sorted().map(SignalDomainPresentation.label).joined(separator: " · "))
                                        .font(.system(size: 9)).foregroundStyle(WatchPalette.orange).lineLimit(2)
                                    Text(entry.visibleSources.map(\.label).joined(separator: " · "))
                                        .font(.system(size: 8)).foregroundStyle(.secondary).lineLimit(2)
                                    if let disclosure = entry.headlineTranslationDisclosure {
                                        Text(disclosure).font(.system(size: 8)).foregroundStyle(.secondary)
                                    }
                                    if let location = entry.location_name ?? entry.country_iso2 {
                                        Text(location).font(.system(size: 9)).foregroundStyle(.secondary)
                                    }
                                    Label("Read sources", systemImage: "link").font(.system(size: 9))
                                }
                                .frame(maxWidth: .infinity, alignment: .leading)
                            }
                            .buttonStyle(.plain)
                        }
                        if overview.timeline.isEmpty {
                            Text("No updates in this scope. Try a wider window.").font(.caption2).foregroundStyle(.secondary)
                        }
                        NavigationLink("How it’s measured") {
                            ScrollView {
                                VStack(alignment: .leading, spacing: 10) {
                                    Text(overview.coverage.notice)
                                    Text(overview.coverage.comparison_notice)
                                    Text(overview.coverage.priority_notice)
                                }
                                .font(.caption2).padding()
                            }
                        }
                        .font(.system(size: 9))
                    }
                } else if let error = model.overviewError {
                    Text(error).font(.caption2).foregroundStyle(.secondary)
                    Button("Retry overview") { Task { await model.refreshOverview() } }
                        .font(.caption2)
                } else {
                    ProgressView("Loading overview").font(.caption2)
                }
            }
        }
        .task(id: "\(model.overviewScope.requestKey)|\(model.intelligenceOverview?.snapshot?.isWarming == true)") {
            guard model.intelligenceOverview?.snapshot?.isWarming == true else { return }
            while !Task.isCancelled, model.intelligenceOverview?.snapshot?.isWarming == true {
                do { try await Task.sleep(nanoseconds: 15_000_000_000) }
                catch { return }
                guard !Task.isCancelled else { return }
                await model.refreshOverview()
            }
        }
    }

    private func sparkline(_ overview: IntelligenceOverview) -> some View {
        let maximum = max(overview.buckets.map(\.event_count).max() ?? 0, 1)
        return HStack(alignment: .bottom, spacing: 2) {
            ForEach(overview.buckets) { bucket in
                RoundedRectangle(cornerRadius: 1)
                    .fill(WatchPalette.orange.opacity(bucket.event_count == 0 ? 0.12 : 0.85))
                    .frame(maxWidth: .infinity)
                    .frame(height: max(2, 28 * CGFloat(bucket.event_count) / CGFloat(maximum)))
            }
        }
        .frame(height: 28, alignment: .bottom)
        .accessibilityLabel("Updated investigations across the selected time window")
    }
}

private struct WatchOverviewFilters: View {
    @EnvironmentObject private var model: WatchAppModel
    private var countries: [String] {
        Array(Set((model.intelligenceOverview?.locations.compactMap(\.country_iso2) ?? [])
            + (model.selectedCountry.map { [$0] } ?? []))).sorted()
    }
    var body: some View {
        Form {
            Picker("Priority", selection: $model.overviewPriority) {
                Text("High priority").tag("high")
                Text("All events").tag("all")
            }
            Picker("Time window", selection: $model.overviewHours) {
                Text("24 hours").tag(24)
                Text("3 days").tag(72)
                Text("7 days").tag(168)
            }
            Picker("Topic", selection: $model.overviewTopic) {
                Text("All topics").tag(Optional<String>.none)
                ForEach(IntelligenceOverviewScope.topics, id: \.key) { topic in
                    Text(topic.label).tag(Optional(topic.key))
                }
            }
            Picker("Location", selection: Binding(
                get: { model.selectedCountry },
                set: { country in Task { await model.selectCountry(country ?? "GLOBAL") } }
            )) {
                Text("Worldwide").tag(Optional<String>.none)
                ForEach(countries, id: \.self) { country in
                    Text(Locale.current.localizedString(forRegionCode: country) ?? country).tag(Optional(country))
                }
            }
        }
        .navigationTitle("Overview filters")
        .onChange(of: model.overviewHours) { _ in Task { await model.refreshOverview() } }
        .onChange(of: model.overviewTopic) { _ in Task { await model.refreshOverview() } }
        .onChange(of: model.overviewPriority) { _ in Task { await model.refreshOverview() } }
    }
}

@MainActor
private struct WatchCountryContextView: View {
    let country: String
    @EnvironmentObject private var model: WatchAppModel
    @State private var weather: CountryWeather?
    @State private var market: CountryMarketOverview?
    @State private var weatherLoading = true
    @State private var marketLoading = true
    @State private var weatherFailed = false
    @State private var marketFailed = false
    @State private var retry = 0

    var body: some View {
        WatchCard {
            VStack(alignment: .leading, spacing: 7) {
                WatchSectionLabel(title: "Country conditions", icon: "cloud.sun")
                if let weather {
                    Text("\(weather.temp_c.map { String(format: "%.0f°C", $0) } ?? "—") · \(weather.weather_desc ?? weather.weather_main ?? "Weather")")
                        .font(.caption.weight(.semibold))
                    Text("\(weather.location_name ?? country) · reference location").font(.system(size: 9)).foregroundStyle(.secondary)
                    if let wind = weather.wind_speed { Text("Wind \(wind.formatted()) m/s").font(.caption2) }
                    ForEach(Array((weather.forecast ?? []).prefix(3))) { day in
                        HStack {
                            Text(APIDateParser.parse(day.forecast_time)?.formatted(.dateTime.weekday(.abbreviated)) ?? String(day.forecast_time.prefix(10)))
                            Spacer()
                            Text("\(day.temp_min_c.map { String(format: "%.0f", $0) } ?? "—")–\(day.temp_max_c.map { String(format: "%.0f°C", $0) } ?? "—")")
                        }.font(.system(size: 9))
                    }
                    if let count = weather.alert_count, count > 0 { Text("\(count) official weather alerts").font(.caption2).foregroundStyle(WatchPalette.orange) }
                    Text(weather.observedDate?.formatted(date: .abbreviated, time: .shortened) ?? weather.observed_at)
                        .font(.system(size: 8)).foregroundStyle(.secondary)
                } else if weatherLoading { ProgressView("Weather").font(.caption2) }
                else { Text(weatherFailed ? "Weather unavailable" : "No retained weather sample").font(.caption2).foregroundStyle(.secondary) }
                if let market {
                    Divider()
                    Text("Markets & economy").font(.caption.weight(.semibold))
                    if let change = market.index_change_percent { Text("\(market.index_name ?? market.index_source ?? "Benchmark") · \(change.formatted(.number.precision(.fractionLength(1))))%") .font(.caption2) }
                    if let change = market.fx_change_percent { Text("\(market.currency ?? "FX") vs EUR · \(change.formatted(.number.precision(.fractionLength(1))))%") .font(.caption2) }
                    if let growth = market.gdp_growth { Text("GDP growth \(growth.formatted())% · \(market.gdp_year.map { String($0) } ?? "")").font(.system(size: 9)) }
                } else if marketLoading { ProgressView("Market context").font(.caption2) }
                if weatherFailed || marketFailed { Button("Retry conditions") { retry += 1 }.font(.caption2) }
            }
        }
        .task(id: "\(country)|\(retry)") {
            weather = nil; market = nil; weatherLoading = true; marketLoading = true; weatherFailed = false; marketFailed = false
            async let weatherRead: Void = loadWeather()
            async let marketRead: Void = loadMarket()
            _ = await (weatherRead, marketRead)
        }
    }
    private func loadWeather() async {
        do { let value = try await model.readCountryWeather(country: country); guard !Task.isCancelled else { return }; weather = value; weatherLoading = false }
        catch { guard !Task.isCancelled else { return }; weatherFailed = true; weatherLoading = false }
    }
    private func loadMarket() async {
        do { let value = try await model.readCountryMarket(country: country); guard !Task.isCancelled else { return }; market = value; marketLoading = false }
        catch { guard !Task.isCancelled else { return }; marketFailed = true; marketLoading = false }
    }
}

@MainActor
private struct WatchSelectedEventView: View {
    let event: IntelligenceEvent
    @EnvironmentObject private var model: WatchAppModel
    @State private var detail: IntelligenceEventDetail?
    @State private var failed = false
    @State private var retry = 0
    @State private var movements: EventTransportDetail?
    @State private var showsMovements = false
    @State private var movementFailed = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 9) {
                Text(event.title).font(.headline)
                Text(event.location_name ?? event.primary_country_iso2 ?? "Location unresolved").font(.caption2).foregroundStyle(.secondary)
                Text(event.summary).font(.caption)
                if let detail {
                    if let photo = detail.event_images.first {
                        WatchEventPreview(path: photo.preview_url)
                        Text(photo.source_name).font(.system(size: 8)).foregroundStyle(.secondary).lineLimit(1)
                    } else if let scene = detail.earth_observations.first(where: { $0.preferredDisplayAsset != nil }), let asset = scene.preferredDisplayAsset {
                        WatchEventPreview(path: asset.url)
                        Text("Satellite · \(scene.mission)").font(.system(size: 8)).foregroundStyle(.secondary)
                    } else if let photo = detail.news_images.first {
                        WatchEventPreview(path: photo.preview_url)
                        Text(photo.publisher).font(.system(size: 8)).foregroundStyle(.secondary)
                    }
                    let sourceGroups = Dictionary(grouping: detail.evidence.filter { $0.relationship != "assessment" }, by: \.domain)
                    Text(sourceGroups.keys.sorted().map { "\($0.capitalized) \(sourceGroups[$0]?.count ?? 0)" }.joined(separator: " → "))
                        .font(.caption2).foregroundStyle(WatchPalette.orange)
                    if let anomaly = detail.evidence.first(where: { $0.domain == "transport" && $0.evidence_type == "rolling_baseline_anomaly" }),
                       let current = anomaly.metadata?.object?["current"]?.number, let baseline = anomaly.metadata?.object?["baseline"]?.number {
                        Text("Tracked movements").font(.caption.weight(.semibold))
                        Text("Observed \(current.formatted()) · baseline \(baseline.formatted())").font(.caption2)
                        Button {
                            showsMovements.toggle()
                        } label: {
                            Label("Movement details", systemImage: showsMovements ? "chevron.up" : "chevron.down")
                        }.font(.caption2).accessibilityValue(showsMovements ? "Expanded" : "Collapsed")
                        if showsMovements {
                            if let movements {
                                Text(movements.location_name).font(.caption2)
                                if !movements.hours.isEmpty {
                                    Chart(movements.hours) { hour in
                                        BarMark(x: .value("UTC hour", hour.utcHour), y: .value("Tracked movements", hour.arrivals + hour.departures))
                                            .foregroundStyle(WatchPalette.sage)
                                    }.frame(height: 85)
                                }
                                ForEach(Array(movements.movements.prefix(4))) { movement in
                                    Text("\(movement.event_type) · \(movement.entity_name ?? movement.entity_id)").font(.system(size: 9))
                                }
                                Text(movements.notice).font(.system(size: 8)).foregroundStyle(.secondary)
                            } else if movementFailed { Text("Movement detail unavailable").font(.caption2) }
                            else { ProgressView() }
                        }
                    }
                    NavigationLink {
                        ScrollView {
                            VStack(alignment: .leading, spacing: 12) {
                                ForEach(detail.evidence) { source in
                                    VStack(alignment: .leading, spacing: 5) {
                                        Text(source.domain == "social" ? "Social · unverified claim" : source.domain.capitalized).font(.caption.weight(.semibold)).foregroundStyle(WatchPalette.orange)
                                        Text(source.source_title ?? source.metadata?.object?["title"]?.string ?? source.evidence_type.replacingOccurrences(of: "_", with: " ")).font(.caption.weight(.semibold))
                                        if let text = source.source_summary ?? source.metadata?.object?["summary"]?.string { Text(text).font(.caption2) }
                                        Text(source.attribution ?? source.source_name ?? "Attributed source").font(.system(size: 8)).foregroundStyle(.secondary)
                                        if source.domain == "podcast" { Text("Transcript interpretation · not independent confirmation").font(.system(size: 8)).foregroundStyle(.secondary) }
                                        ForEach(source.transcript_excerpts ?? []) { excerpt in
                                            Text(excerpt.timeLabel).font(.system(size: 9, weight: .semibold))
                                            Text(excerpt.quote).font(.caption2)
                                        }
                                    }
                                    Divider()
                                }
                            }
                        }.navigationTitle("Event sources")
                    } label: { Label("Sources · \(detail.evidence.count)", systemImage: "link") }.font(.caption2)
                } else if failed {
                    Text("Event detail unavailable").font(.caption2)
                    Button("Retry event") { retry += 1 }.font(.caption2)
                } else { ProgressView("Loading evidence").font(.caption2) }
                Button { model.openOnPhone("intelligence", country: event.primary_country_iso2, eventID: event.id) }
                    label: { Label("Continue on iPhone", systemImage: "iphone") }.font(.caption2).buttonStyle(.bordered)
            }.padding(.horizontal, 3)
        }
        .navigationTitle("Event")
        .containerBackground(WatchPalette.navy.gradient, for: .navigation)
        .task(id: retry) {
            failed = false
            do { let value = try await model.readEvent(id: event.id); guard !Task.isCancelled else { return }; detail = value }
            catch { guard !Task.isCancelled else { return }; failed = true }
        }
        .task(id: showsMovements) {
            guard showsMovements, movements == nil else { return }
            do { let value = try await model.readEventTransport(id: event.id); guard !Task.isCancelled else { return }; movements = value; movementFailed = value == nil }
            catch { guard !Task.isCancelled else { return }; movementFailed = true }
        }
    }
}

@MainActor
private struct WatchEventPreview: View {
    let path: String
    @EnvironmentObject private var model: WatchAppModel
    @State private var image: CGImage?
    var body: some View {
        Group {
            if let image { Image(decorative: image, scale: 1).resizable().scaledToFit().clipShape(RoundedRectangle(cornerRadius: 8)) }
        }
        .task(id: path) {
            guard StoredImagePath.isValid(path), let data = try? await model.readEventImage(path: path),
                  !Task.isCancelled, let source = CGImageSourceCreateWithData(data as CFData, nil) else { return }
            image = CGImageSourceCreateThumbnailAtIndex(source, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceThumbnailMaxPixelSize: 320, kCGImageSourceCreateThumbnailWithTransform: true] as CFDictionary)
        }
    }
}

@MainActor
private struct WatchScopeMarketsGlance: View {
    let country: String?
    @EnvironmentObject private var model: WatchAppModel
    @State private var rows: [CountryMarketOverview] = []
    var body: some View {
        WatchCard {
            VStack(alignment: .leading, spacing: 6) {
                NavigationLink { WatchMarketsView().task { await model.loadOptionalContext("markets") } } label: { Label("Markets & economy", systemImage: "chart.line.uptrend.xyaxis") }.font(.caption.weight(.semibold))
                ForEach(Array(rows.filter { country == nil || $0.country == country }.sorted { abs($0.composite_change_percent ?? 0) > abs($1.composite_change_percent ?? 0) }.prefix(3))) { row in
                    Text("\(row.country) · \(row.currency ?? "FX") \(row.fx_change_percent.map { String(format: "%+.1f%%", $0) } ?? "—") vs EUR · \(row.fx_period_end ?? "period unavailable")")
                        .font(.system(size: 9))
                }
                Text("Saved market observations; periods differ.").font(.system(size: 8)).foregroundStyle(.secondary)
            }
        }
        .task { rows = (try? await model.readMarketCountries()) ?? [] }
    }
}

@MainActor
private struct WatchScopedTransportBrowser: View {
    let country: String?
    @EnvironmentObject private var model: WatchAppModel
    @State private var value: TransportOverview?
    @State private var failed = false
    @State private var retry = 0
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                Text(country.map { "\($0) transport" } ?? "Global transport").font(.headline)
                if let value {
                    Text("\(value.summary.modes.maritime.active) vessels · \(value.summary.modes.aviation.active) flights").font(.caption)
                    if let history = value.history {
                        Text("Daily sampled vehicles · retained year").font(.caption.weight(.semibold))
                        Chart(history.series) { point in
                            if let date = point.date, point.observed_hours > 0 {
                                BarMark(x: .value("Date", date), y: .value("Daily peak sample", (point.maritime_entities ?? 0) + (point.aviation_entities ?? 0)))
                                    .foregroundStyle(WatchPalette.sage)
                            }
                        }.frame(height: 95)
                        Text("\(history.observed_days) observed days · gaps mean missing data").font(.system(size: 9)).foregroundStyle(.secondary)
                        ForEach(history.comparisons ?? []) { comparison in
                            Text("\(comparison.label): \(comparison.comparable ? comparison.change_percent.map { String(format: "%+.1f%%", $0) } ?? "no baseline" : "insufficient coverage")")
                                .font(.caption2)
                        }
                    } else { Text("Choose a country on the World map for retained history.").font(.caption2).foregroundStyle(.secondary) }
                    ForEach(Array((value.ports ?? []).prefix(6))) { port in
                        Text("\(port.location_name) · \(port.arrivals) in / \(port.departures) out").font(.caption2)
                    }
                    ForEach(Array(value.routes.prefix(6))) { route in
                        Text("\(route.origin_country) → \(route.destination_country) · \(route.active_count)").font(.caption2)
                    }
                    Text("Partial AIS/ADS-B coverage; monitored samples, not complete national traffic.").font(.system(size: 8)).foregroundStyle(.secondary)
                    Button { model.openOnPhone("transport", country: country) } label: { Label("Explore on iPhone", systemImage: "iphone") }.font(.caption2)
                } else if failed { Button("Retry transport") { retry += 1 }.font(.caption2) }
                else { ProgressView("Saved transport") }
            }
        }.navigationTitle("Transport")
        .task(id: "\(country ?? "global")|\(retry)") {
            failed = false; value = nil
            do { let result = try await model.readScopedTransport(country: country); guard !Task.isCancelled else { return }; value = result }
            catch { guard !Task.isCancelled else { return }; failed = true }
        }
    }
}

private struct WatchTopicSearch: View {
    let onApply: () -> Void
    @EnvironmentObject private var model: WatchAppModel
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    var body: some View {
        Form {
            TextField("Topic or place",text:$query).onSubmit { apply() }
            Button("Search developments") { apply() }
            if !model.overviewQuery.isEmpty { Button("Clear search") { query = ""; apply() } }
            Text("Search the selected country and period.").font(.caption2)
        }.navigationTitle("Search").onAppear { query = model.overviewQuery }
    }
    private func apply() {
        onApply()
        model.overviewQuery = String(query.trimmingCharacters(in:.whitespacesAndNewlines).prefix(200))
        Task { await model.refreshOverview() }; dismiss()
    }
}
