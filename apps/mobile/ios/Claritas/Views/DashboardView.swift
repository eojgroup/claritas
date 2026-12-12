import SwiftUI
import Charts
import MapKit
import UIKit

struct DashboardView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.colorScheme) private var colorScheme
    @AppStorage("DEFAULT_LIST_MODE") private var defaultListModeRaw: String = "news"
    @State private var query: String = ""
    @State private var listMode: ListMode = .news
    @State private var section: DashboardSection = .overview
    @State private var minTemp: String = ""
    @State private var hasAppliedStoredModes: Bool = false
    @State private var showsCountryFocus = false
    @State private var showsExpandedMap = false

    enum ListMode: String, CaseIterable { case news, weather, market }
    enum DashboardSection: String, CaseIterable { case overview, news, weather, market }

    var body: some View {
        WorldMapWorkspace()
    }

    private func eventContextPresented(inExpandedMap: Bool) -> Binding<Bool> {
        Binding(
            get: { model.selectedIntelligenceEventID != nil && showsExpandedMap == inExpandedMap },
            set: { if !$0 { model.selectedIntelligenceEventID = nil } }
        )
    }

    private var eventContextSheet: some View {
        NavigationStack {
            if let eventID = model.selectedIntelligenceEventID {
                IntelligenceWorkspaceView(contextualEventID: eventID)
                    .navigationTitle("Event")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .confirmationAction) {
                            Button("Done") { model.selectedIntelligenceEventID = nil }
                        }
                    }
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    private var mobileNewsPulse: some View {
        let ranked = mobileNewsScopeMatchesSelection ? model.rankedNews : []

        return VStack(alignment: .leading, spacing: 0) {
            HStack {
                Label("LATEST REPORTING", systemImage: "newspaper")
                    .font(.caption2.weight(.bold))
                    .tracking(1.1)
                    .foregroundStyle(ClaritasPalette.shellAccent(for: colorScheme))
                Spacer()
                Button("All news") { openCompactDestination("news") }
                    .font(.caption.weight(.semibold))
            }
            .padding(.bottom, 9)

            mobileNewsCategorySelector
                .padding(.bottom, 8)

            if let error = model.rankedNewsLoadError, !error.isEmpty, !model.isRefreshingRankedNews {
                VStack(alignment: .leading, spacing: 8) {
                    Label("Latest reporting could not be loaded", systemImage: "exclamationmark.triangle")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(ClaritasPalette.negativeText(for: colorScheme))
                    Text(error)
                        .font(.caption)
                        .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                        .lineLimit(3)
                    Button("Retry") {
                        Task {
                            await model.refreshRankedNews(
                                country: mobileNewsCountry,
                                category: model.selectedNewsCategory
                            )
                        }
                    }
                    .buttonStyle(.bordered)
                }
                .padding(.vertical, 8)
            } else if ranked.isEmpty {
                HStack(spacing: 8) {
                    if model.isRefreshingRankedNews || !mobileNewsScopeMatchesSelection {
                        ProgressView()
                            .controlSize(.small)
                    }
                    Text(
                        model.isRefreshingRankedNews || !mobileNewsScopeMatchesSelection
                            ? "Loading latest reporting for this category…"
                            : "No recent reporting is available in this category."
                    )
                    .font(.subheadline)
                    .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                }
                .padding(.vertical, 8)
            } else {
                ForEach(Array(ranked.prefix(2).enumerated()), id: \.element.id) { index, item in
                    Button {
                        model.selectNewsItem(item)
                        openCompactDestination("news")
                    } label: {
                        HStack(alignment: .top, spacing: 10) {
                            VStack(alignment: .leading, spacing: 6) {
                                Text("\(newsSourceLabel(item) ?? "Reporting source") · \(item.chronologyDisplayText)")
                                    .font(.caption2)
                                    .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                                Text(item.presentationTitle)
                                    .font(.subheadline.weight(index == 0 ? .semibold : .medium))
                                    .foregroundStyle(ClaritasPalette.shellInk(for: colorScheme))
                                    .multilineTextAlignment(.leading)
                                    .lineLimit(2)
                                if let event = item.additionalContextEvents.first {
                                    Text(event.additionalContextLabel)
                                        .font(.caption2.weight(.semibold))
                                        .foregroundStyle(ClaritasPalette.dataBlue(for: colorScheme))
                                        .lineLimit(1)
                                }
                            }
                            Spacer(minLength: 4)
                            Image(systemName: "chevron.right")
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                                .padding(.top, 3)
                        }
                        .padding(.vertical, 10)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(
                        "Open reporting: \(item.presentationTitle). \(item.priorityAccessibilitySummary)"
                    )
                    if index < min(ranked.count, 2) - 1 { Divider() }
                }
            }
        }
        .padding(14)
        .brandGlass(cornerRadius: ClaritasLayout.panelRadius, elevated: true)
    }

    private var mobileNewsCategorySelector: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 7) {
                ForEach(model.rankedNewsCategoryOptions(country: mobileNewsCountry)) { category in
                    let selected = model.selectedNewsCategory == category.code
                    Button {
                        model.setNewsCategory(category.code)
                    } label: {
                        HStack(spacing: 4) {
                            Text(category.label)
                            if let count = category.count {
                                Text("\(count)")
                                    .monospacedDigit()
                                    .opacity(0.72)
                            }
                        }
                            .font(.caption2.weight(.semibold))
                            .padding(.horizontal, 10)
                            .frame(minHeight: ClaritasLayout.minimumTouchTarget)
                            .foregroundStyle(
                                selected
                                    ? ClaritasPalette.shellInk(for: colorScheme)
                                    : ClaritasPalette.shellMuted(for: colorScheme)
                            )
                            .background(
                                selected
                                    ? ClaritasPalette.shellHighlight(for: colorScheme)
                                    : ClaritasPalette.shellSurface(for: colorScheme),
                                in: Capsule()
                            )
                            .overlay(
                                Capsule().stroke(
                                    selected
                                        ? ClaritasPalette.shellAccent(for: colorScheme)
                                        : ClaritasPalette.shellBorder(for: colorScheme),
                                    lineWidth: 1
                                )
                            )
                    }
                    .buttonStyle(.plain)
                    .disabled(category.isKnownEmpty)
                    .accessibilityLabel("\(category.label) news")
                    .accessibilityValue(
                        "\(selected ? "Selected" : "Not selected")"
                        + (category.count.map { ", \($0) stories" } ?? "")
                    )
                }
            }
            .padding(.horizontal, 1)
        }
    }

    private var mobileNewsRequestKey: String {
        "\(model.selectedNewsCategory)|\(mobileNewsCountry ?? "global")"
    }

    private var mobileNewsScopeMatchesSelection: Bool {
        model.rankedNewsScopeCountry == mobileNewsCountry
            && model.rankedNewsScopeCategory == model.selectedNewsCategory
    }

    private var mobileNewsCountry: String? {
        guard let country = model.selectedCountry?.trimmingCharacters(in: .whitespacesAndNewlines).uppercased(),
              country.range(of: "^[A-Z]{2}$", options: .regularExpression) != nil else {
            return nil
        }
        return country
    }

    private var mobileQuickActions: some View {
        HStack(spacing: 10) {
            mobileAction(
                title: "Country",
                detail: "Local context",
                icon: "globe.europe.africa"
            ) { showsCountryFocus = true }
            mobileAction(
                title: "News",
                detail: "Source reporting",
                icon: "newspaper"
            ) { openCompactDestination("news") }
            mobileAction(
                title: "Transport",
                detail: "Routes & history",
                icon: "point.topleft.down.to.point.bottomright.curvepath"
            ) { openCompactDestination("transport") }
        }
    }

    private func mobileAction(
        title: String,
        detail: String,
        icon: String,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 6) {
                Image(systemName: icon)
                    .font(.headline)
                    .foregroundStyle(ClaritasPalette.dataBlue(for: colorScheme))
                Text(title)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(ClaritasPalette.shellInk(for: colorScheme))
                    .lineLimit(1)
                Text(detail)
                    .font(.system(size: 9))
                    .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, minHeight: 72, alignment: .leading)
            .padding(11)
            .brandGlass(cornerRadius: 12)
        }
        .buttonStyle(.plain)
    }

    private var mobileSelectionBar: some View {
        Button { showsCountryFocus = true } label: {
            HStack(spacing: 10) {
                Image(systemName: "mappin.and.ellipse")
                    .foregroundStyle(ClaritasPalette.shellAccent(for: colorScheme))
                VStack(alignment: .leading, spacing: 2) {
                    Text("CURRENT MAP FOCUS")
                        .font(.system(size: 9, weight: .bold))
                        .tracking(1)
                        .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                    Text("\(mobileCountryName) · Open country context")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(ClaritasPalette.shellInk(for: colorScheme))
                }
                Spacer()
                Image(systemName: "chevron.up")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
            }
            .padding(13)
            .brandGlass(cornerRadius: 12, elevated: true)
        }
        .buttonStyle(.plain)
    }

    private var mobileCountryFocusSheet: some View {
        BrandBackground {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    CountryProfileView(selectedCountry: model.selectedCountry)
                        .padding(16)
                        .brandGlass(cornerRadius: ClaritasLayout.panelRadius, elevated: true)
                    HStack(spacing: 10) {
                        Button {
                            showsCountryFocus = false
                            openCompactDestination("news")
                        } label: {
                            Label("Related news", systemImage: "newspaper")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.borderedProminent)

                        Button {
                            showsCountryFocus = false
                            openCompactDestination("intelligence")
                        } label: {
                            Label("Events", systemImage: "scope")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.bordered)
                    }
                    Button {
                        showsCountryFocus = false
                        openCompactDestination("transport")
                    } label: {
                        Label("Open country transport and corridor history", systemImage: "point.topleft.down.to.point.bottomright.curvepath")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                }
                .padding(16)
            }
        }
    }

    private func openCompactDestination(_ destination: String) {
        NotificationCenter.default.post(
            name: .claritasWatchOpenDestination,
            object: destination,
            userInfo: ["country": model.selectedCountry ?? ""]
        )
    }

    private var legacyDashboard: some View {
        DashboardBackground {
            ScrollView {
                VStack(spacing: 18) {
                    DashboardHeaderView()

                    DashboardCard {
                        VStack(alignment: .leading, spacing: 12) {
                            Text("Workspace")
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                            Picker("Workspace", selection: $section) {
                                Text("Overview").tag(DashboardSection.overview)
                                Text("News").tag(DashboardSection.news)
                                Text("Weather").tag(DashboardSection.weather)
                                Text("Markets").tag(DashboardSection.market)
                            }
                            .pickerStyle(.segmented)

                            HStack(spacing: 8) {
                                Image(systemName: "magnifyingglass")
                                    .foregroundStyle(.secondary)
                                TextField("Search news, weather, or markets", text: $query)
                                    .textInputAutocapitalization(.never)
                                    .autocorrectionDisabled()
                                if !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                                    Button("Clear") { query = "" }
                                        .buttonStyle(.bordered)
                                }
                            }
                            .padding(10)
                            .background(searchFieldBackground, in: RoundedRectangle(cornerRadius: 10))
                            .overlay(
                                RoundedRectangle(cornerRadius: 10)
                                    .stroke(searchFieldStroke, lineWidth: 1)
                            )

                            HStack(spacing: 10) {
                                if let selected = model.selectedCountry?.uppercased() {
                                    Text("Country: \(selected)")
                                        .font(.caption.weight(.semibold))
                                        .foregroundStyle(.secondary)
                                }
                                if let selectedSymbol = model.selectedSymbol {
                                    Text("Symbol: \(selectedSymbol)")
                                        .font(.caption.weight(.semibold))
                                        .foregroundStyle(.secondary)
                                }
                                Spacer()
                                if model.selectedCountry != nil || model.selectedSymbol != nil {
                                    Button("Clear focus") {
                                        model.clearSelection()
                                    }
                                    .buttonStyle(.bordered)
                                }
                            }
                        }
                    }

                    if section == .overview {
                        SignalMapPanel(
                            height: 350,
                            allowsComparison: true,
                            showsCountryProfile: false,
                            overviewOnly: true
                        )
                        overviewMetricsCard
                    }

                    if hasSearchQuery {
                        searchPreviewCard
                    }

                    if section == .overview {
                        DashboardCard {
                            VStack(spacing: 12) {
                                HStack {
                                    Text("List")
                                        .font(.headline)
                                    Spacer()
                                    Picker("List Mode", selection: $listMode) {
                                        Text("News").tag(ListMode.news)
                                        Text("Weather").tag(ListMode.weather)
                                        Text("Markets").tag(ListMode.market)
                                    }
                                    .pickerStyle(.segmented)
                                    .frame(maxWidth: 220)
                                }

                                if listMode == .news {
                                    NewsListView(items: filteredNews(), onSelectCountry: { iso in
                                        model.selectedCountry = iso
                                    })
                                } else if listMode == .weather {
                                    WeatherListView(
                                        items: filteredWeather(),
                                        minTemp: $minTemp,
                                        isRefreshing: model.isRefreshingWeather,
                                        onRefresh: { Task { await model.refreshWeatherNow() } },
                                        onSelectCountry: { iso in
                                            model.selectedCountry = iso
                                        }
                                    )
                                } else {
                                    CountryMarketListView(
                                        rows: model.countryMarkets,
                                        selectedCountry: model.selectedCountry,
                                        isRefreshing: model.isRefreshingMarketQuotes,
                                        onRefresh: { Task { await model.refreshMarketQuotes(forceRefresh: true) } },
                                        onSelectCountry: { model.selectedCountry = $0.uppercased() }
                                    )
                                }
                            }
                        }

                        DashboardCard {
                            CountryProfileView(selectedCountry: model.selectedCountry)
                        }
                    } else if section == .news {
                        DashboardCard {
                            VStack(alignment: .leading, spacing: 10) {
                                Text("News stream")
                                    .font(.headline)
                                Text("Showing \(filteredNews().count) of \(model.news.count) items")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                NewsListView(items: filteredNews(), onSelectCountry: { iso in
                                    model.selectedCountry = iso
                                })
                            }
                        }
                    } else if section == .weather {
                        DashboardCard {
                            WeatherListView(
                                items: filteredWeather(),
                                minTemp: $minTemp,
                                isRefreshing: model.isRefreshingWeather,
                                onRefresh: { Task { await model.refreshWeatherNow() } },
                                onSelectCountry: { iso in
                                    model.selectedCountry = iso
                                }
                            )
                        }
                    } else {
                        DashboardCard {
                            CountryMarketListView(
                                rows: model.countryMarkets,
                                selectedCountry: model.selectedCountry,
                                isRefreshing: model.isRefreshingMarketQuotes,
                                onRefresh: { Task { await model.refreshMarketQuotes(forceRefresh: true) } },
                                onSelectCountry: { model.selectedCountry = $0.uppercased() }
                            )
                        }
                    }

                    DashboardCard {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("Cross-signal relation")
                                .font(.headline)
                            if let relationCountry {
                                Text("Country context: \(relationCountry)")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                if let weather = relatedWeather {
                                    Text("Weather: \(valueOrDash(weather.temp_c))°C, \(valueOrDash(weather.humidity))% humidity, \(weather.weather_main ?? "—")")
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                } else {
                                    Text("Weather: No recent snapshot")
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }

                                if !relatedMarkets.isEmpty {
                                    VStack(alignment: .leading, spacing: 6) {
                                        Text("Related symbols")
                                            .font(.caption.weight(.semibold))
                                        ForEach(relatedMarkets.prefix(4)) { quote in
                                            Button(action: {
                                                model.selectedSymbol = quote.symbol
                                                section = .market
                                            }) {
                                                HStack {
                                                    Text(quote.symbol)
                                                    Spacer()
                                                    Text(changeLabel(quote))
                                                        .foregroundStyle(changeColor(quote))
                                                }
                                                .font(.caption)
                                            }
                                            .buttonStyle(.plain)
                                        }
                                    }
                                }

                                if !relatedNews.isEmpty {
                                    VStack(alignment: .leading, spacing: 6) {
                                        Text("Related headlines")
                                            .font(.caption.weight(.semibold))
                                        ForEach(relatedNews.prefix(3)) { item in
                                            VStack(alignment: .leading, spacing: 2) {
                                                Text(item.presentationTitle)
                                                    .font(.caption)
                                                    .foregroundStyle(.secondary)
                                                if let disclosure = item.translationDisclosure {
                                                    Text(disclosure)
                                                        .font(.caption2.weight(.semibold))
                                                        .foregroundStyle(ClaritasPalette.dataBlue(for: colorScheme))
                                                }
                                            }
                                        }
                                    }
                                }
                            } else {
                                Text("Select a country from news/weather or a market symbol to link signals.")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        }
                    }

                    FooterLinksView()
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 24)
            }
        }
        .onAppear {
            guard !hasAppliedStoredModes else { return }
            listMode = ListMode(rawValue: defaultListModeRaw) ?? .news
            hasAppliedStoredModes = true
        }
    }

    private var mobileCommandHeader: some View {
        HStack(alignment: .top, spacing: 12) {
            BrandSectionHeader(
                kicker: "GLOBAL SIGNAL DESK",
                title: "Decision pulse",
                detail: "Map first. Only the signals that need attention now."
            )
            Spacer(minLength: 4)
            HStack(spacing: 6) {
                Circle()
                    .fill(ClaritasPalette.positiveText(for: colorScheme))
                    .frame(width: 7, height: 7)
                Text("Live")
                    .font(.caption.weight(.semibold))
            }
            .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
            .padding(.horizontal, 10)
            .frame(minHeight: ClaritasLayout.minimumTouchTarget)
            .background(
                ClaritasPalette.shellSurfaceMuted(for: colorScheme),
                in: Capsule()
            )
        }
        .padding(16)
        .brandGlass(cornerRadius: ClaritasLayout.panelRadius, elevated: true)
    }

    private var mobilePostureStrip: some View {
        HStack(alignment: .top, spacing: 0) {
            mobileMetric(
                label: "Coverage",
                value: "\(model.countryStats.count)",
                detail: "countries",
                tone: ClaritasPalette.shellAccentSecondary(for: colorScheme)
            )
            Divider()
            mobileMetric(
                label: "Thresholds",
                value: "\(mobileThresholdCount)",
                detail: "need review",
                tone: mobileThresholdCount > 0
                    ? ClaritasPalette.negativeText(for: colorScheme)
                    : ClaritasPalette.positiveText(for: colorScheme)
            )
            Divider()
            mobileMetric(
                label: "Markets",
                value: String(format: "%+.1f%%", mobileMarketAverage),
                detail: "tracked avg.",
                tone: mobileMarketAverage >= 0
                    ? ClaritasPalette.positiveText(for: colorScheme)
                    : ClaritasPalette.negativeText(for: colorScheme)
            )
        }
        .padding(.vertical, 12)
        .brandGlass(cornerRadius: ClaritasLayout.panelRadius, elevated: true)
    }

    private func mobileMetric(label: String, value: String, detail: String, tone: Color) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label.uppercased())
                .font(.system(size: 9, weight: .semibold))
                .tracking(1)
                .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
            Text(value)
                .font(.headline.monospacedDigit())
                .foregroundStyle(tone)
                .lineLimit(1)
                .minimumScaleFactor(0.75)
            Text(detail)
                .font(.caption2)
                .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 12)
    }

    private var mobileFocusCard: some View {
        BrandCard(title: "Active country profile", icon: "scope") {
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .firstTextBaseline) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(mobileCountryName)
                            .font(.title3.weight(.semibold))
                            .foregroundStyle(ClaritasPalette.shellInk(for: colorScheme))
                        Text(model.selectedCountry?.uppercased() ?? "")
                            .font(.caption.weight(.semibold))
                            .tracking(1.4)
                            .foregroundStyle(ClaritasPalette.shellAccent(for: colorScheme))
                    }
                    Spacer()
                    Button("Clear") {
                        model.clearSelection()
                        showsCountryFocus = false
                    }
                    .buttonStyle(.bordered)
                }

                HStack(alignment: .top, spacing: 10) {
                    mobileFocusMetric(
                        label: "News",
                        value: "\(mobileCountryNews.count)",
                        detail: "stories"
                    )
                    mobileFocusMetric(
                        label: "Weather",
                        value: mobileCountryWeather?.temp_c.map { String(format: "%.0f°C", $0) } ?? "—",
                        detail: mobileCountryWeather?.weather_main ?? "No update"
                    )
                    mobileFocusMetric(
                        label: "Markets",
                        value: mobileCountryMarket?.composite_change_percent.map { String(format: "%+.1f%%", $0) } ?? "—",
                        detail: mobileCountryMarket.map { "\($0.index_source ?? "Benchmark") + ECB · \($0.freshness)" } ?? "No regime"
                    )
                }

                if let leader = mobileCountryLeadership?.roles.first {
                    Divider()
                    HStack(alignment: .top, spacing: 10) {
                        Image(systemName: "person.crop.rectangle.stack")
                            .foregroundStyle(ClaritasPalette.shellAccentSecondary(for: colorScheme))
                        VStack(alignment: .leading, spacing: 2) {
                            Text(leader.roleLabel)
                                .font(.caption)
                                .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                            Text(leader.person_name)
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(ClaritasPalette.shellInk(for: colorScheme))
                        }
                    }
                }
            }
        }
    }

    private func mobileFocusMetric(label: String, value: String, detail: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(label.uppercased())
                .font(.system(size: 9, weight: .semibold))
                .tracking(1)
                .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
            Text(value)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(ClaritasPalette.shellInk(for: colorScheme))
                .lineLimit(1)
                .minimumScaleFactor(0.75)
            Text(detail)
                .font(.caption2)
                .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(10)
        .background(
            ClaritasPalette.shellSurfaceMuted(for: colorScheme),
            in: RoundedRectangle(cornerRadius: 10)
        )
    }

    private var mobilePriorityCard: some View {
        BrandCard(title: "Needs attention", icon: "scope") {
            VStack(spacing: 0) {
                if let headline = mobilePriorityHeadline {
                    Button {
                        model.selectedCountry = headline.country_iso2?.uppercased()
                    } label: {
                        mobileSignalRow(
                            icon: "newspaper",
                            eyebrow: "Headline",
                            value: headline.presentationTitle,
                            detail: [
                                headline.translationDisclosure,
                                headline.country_iso2?.uppercased(),
                                headline.source_name
                            ].compactMap { $0 }.joined(separator: " · "),
                            tone: ClaritasPalette.shellAccent(for: colorScheme)
                        )
                    }
                    .buttonStyle(.plain)
                    Divider()
                }

                if let weather = mobilePriorityWeather {
                    Button {
                        model.selectedCountry = weather.country.uppercased()
                    } label: {
                        mobileSignalRow(
                            icon: "cloud.sun",
                            eyebrow: "Weather exception",
                            value: "\(weather.country.uppercased()) · \(weather.temp_c.map { String(format: "%.0f°C", $0) } ?? "—")",
                            detail: weather.weather_desc ?? weather.weather_main ?? "Current conditions",
                            tone: ClaritasPalette.shellAccentSecondary(for: colorScheme)
                        )
                    }
                    .buttonStyle(.plain)
                    Divider()
                }

                if let market = mobilePriorityMarket {
                    Button {
                        model.selectedCountry = market.country.uppercased()
                    } label: {
                        mobileSignalRow(
                            icon: "chart.line.uptrend.xyaxis",
                            eyebrow: "Market mover",
                            value: "\(market.country) · \(market.composite_change_percent.map { String(format: "%+.2f%%", $0) } ?? "—")",
                            detail: "\(market.index_source ?? "Benchmark") \(market.index_change_percent.map { String(format: "%+.2f%%", $0) } ?? "—") · \(market.currency ?? "FX") \(market.fx_change_percent.map { String(format: "%+.2f%%", $0) } ?? "—")",
                            tone: (market.composite_change_percent ?? 0) >= 0
                                ? ClaritasPalette.positiveText(for: colorScheme)
                                : ClaritasPalette.negativeText(for: colorScheme)
                        )
                    }
                    .buttonStyle(.plain)
                }

                if mobilePriorityHeadline == nil &&
                    mobilePriorityWeather == nil &&
                    mobilePriorityMarket == nil {
                    Text("Current sources have not produced an actionable signal yet.")
                        .font(.subheadline)
                        .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                        .padding(.vertical, 16)
                }
            }
        }
    }

    private func mobileSignalRow(
        icon: String,
        eyebrow: String,
        value: String,
        detail: String,
        tone: Color
    ) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: icon)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(tone)
                .frame(width: 28, height: 28)
                .background(tone.opacity(0.12), in: RoundedRectangle(cornerRadius: 8))
            VStack(alignment: .leading, spacing: 4) {
                Text(eyebrow.uppercased())
                    .font(.system(size: 9, weight: .semibold))
                    .tracking(1)
                    .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                Text(value)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(ClaritasPalette.shellInk(for: colorScheme))
                    .lineLimit(2)
                if !detail.isEmpty {
                    Text(detail)
                        .font(.caption)
                        .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                        .lineLimit(1)
                }
            }
            Spacer()
            Image(systemName: "chevron.right")
                .font(.caption.weight(.semibold))
                .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
        }
        .frame(minHeight: 64)
        .contentShape(Rectangle())
    }

    private var mobileMarketAverage: Double {
        let changes = model.countryMarkets.compactMap(\.composite_change_percent)
        guard !changes.isEmpty else { return 0 }
        return changes.reduce(0, +) / Double(changes.count)
    }

    private var mobileThresholdCount: Int {
        let weatherCount = model.weather.filter {
            ($0.temp_c.map { $0 >= 35 || $0 <= 0 } ?? false) ||
                ($0.humidity.map { $0 >= 85 } ?? false) ||
                ($0.wind_speed.map { $0 >= 15 } ?? false)
        }.count
        let marketCount = model.countryMarkets.filter {
            abs($0.composite_change_percent ?? 0) >= 2
        }.count
        return weatherCount + marketCount
    }

    private var mobilePriorityHeadline: NewsItem? {
        guard let selected = model.selectedCountry?.uppercased() else {
            return model.news.first
        }
        return model.news.first { $0.hasSubjectCountry(selected) }
    }

    private var mobilePriorityWeather: CountryWeather? {
        let rows: [CountryWeather]
        if let selected = model.selectedCountry?.uppercased() {
            rows = model.weather.filter { $0.country.uppercased() == selected }
        } else {
            rows = model.weather
        }
        return rows.max { mobileWeatherSeverity($0) < mobileWeatherSeverity($1) }
    }

    private func mobileWeatherSeverity(_ row: CountryWeather) -> Double {
        let temperature = row.temp_c.map { abs($0 - 20) } ?? 0
        let humidity = max(0, (row.humidity ?? 0) - 70) / 2
        let wind = max(0, (row.wind_speed ?? 0) - 8)
        return temperature + humidity + wind
    }

    private var mobilePriorityMarket: CountryMarketOverview? {
        let rows: [CountryMarketOverview]
        if let selected = model.selectedCountry?.uppercased() {
            rows = model.countryMarkets.filter { $0.country.uppercased() == selected }
        } else {
            rows = model.countryMarkets
        }
        return rows.max { abs($0.composite_change_percent ?? 0) < abs($1.composite_change_percent ?? 0) }
    }

    private var mobileCountryName: String {
        guard let selected = model.selectedCountry?.uppercased() else { return "Global" }
        return Locale(identifier: "en_US").localizedString(forRegionCode: selected) ?? selected
    }

    private var mobileCountryNews: [NewsItem] {
        guard let selected = model.selectedCountry?.uppercased() else { return [] }
        return model.news.filter { $0.hasSubjectCountry(selected) }
    }

    private var mobileCountryWeather: CountryWeather? {
        guard let selected = model.selectedCountry?.uppercased() else { return nil }
        return model.weather
            .filter { $0.country.uppercased() == selected }
            .max { ($0.observedDate ?? .distantPast) < ($1.observedDate ?? .distantPast) }
    }

    private var mobileCountryMarket: CountryMarketOverview? {
        guard let selected = model.selectedCountry?.uppercased() else { return nil }
        return model.countryMarkets.first { $0.country.uppercased() == selected }
    }

    private var mobileCountryLeadership: CountryLeadership? {
        guard let selected = model.selectedCountry?.uppercased() else { return nil }
        return model.leadership.first { $0.country.uppercased() == selected }
    }

    private func filteredWeather() -> [CountryWeather] {
        let minVal: Double? = Double(minTemp)
        var list = model.weather
        if let minVal { list = list.filter { ($0.temp_c ?? -999) >= minVal } }
        if let iso = model.selectedCountry?.uppercased() { list = list.filter { $0.country.uppercased() == iso } }
        return list
    }

    private func filteredNews() -> [NewsItem] {
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        var rows = model.news
        if let iso = model.selectedCountry?.uppercased() {
            rows = rows.filter { $0.hasSubjectCountry(iso) }
        }
        guard !term.isEmpty else { return rows }
        return rows.filter { item in
            let title = "\(item.presentationTitle) \(item.title ?? "")".lowercased()
            let summary = "\(item.presentationSummary ?? "") \(item.summary ?? "")".lowercased()
            let country = item.subjectCountries.joined(separator: " ").lowercased()
            return title.contains(term) || summary.contains(term) || country.contains(term)
        }
    }

    private func filteredMarketQuotes() -> [MarketQuote] {
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let baseRows: [MarketQuote] = {
            if let iso = model.selectedCountry?.uppercased(), !iso.isEmpty {
                return model.marketQuotes.filter { $0.instrument_type != "macro" && ($0.country ?? "").uppercased() == iso }
            }
            return model.marketQuotes.filter { $0.instrument_type != "macro" }
        }()

        guard !term.isEmpty else { return baseRows }
        return baseRows.filter { quote in
            let haystack = [
                quote.symbol,
                quote.company_name ?? "",
                quote.exchange ?? "",
                quote.country ?? "",
                quote.currency ?? "",
                quote.market_code ?? "",
                quote.market_name ?? ""
            ].joined(separator: " ").lowercased()
            return haystack.contains(term)
        }
    }

    private var hasSearchQuery: Bool {
        !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private var focusLabel: String {
        if let country = model.selectedCountry?.uppercased(), !country.isEmpty {
            return country
        }
        if let symbol = model.selectedSymbol?.uppercased(), !symbol.isEmpty {
            return symbol
        }
        return "Global"
    }

    private var uniqueCountryCount: Int {
        var countries = Set<String>()
        model.news.flatMap(\.subjectCountries).forEach { countries.insert($0) }
        model.weather.map(\.country).forEach { countries.insert($0.uppercased()) }
        model.marketQuotes.compactMap(\.country).forEach { countries.insert($0.uppercased()) }
        return countries.count
    }

    private var latestSyncLabel: String {
        let parsed = model.news.compactMap(\.chronologyDate)
            + model.weather.compactMap { APIDateParser.parse($0.observed_at) }
            + model.marketQuotes.compactMap { APIDateParser.parse($0.observed_at) }
        guard let latest = parsed.max() else { return "Awaiting sync" }
        return latest.formatted(date: .abbreviated, time: .shortened)
    }

    private var newsCoverageLabel: String {
        let dates = model.news.compactMap(\.chronologyDate).sorted()
        guard let start = dates.first, let end = dates.last else { return "No dated news" }
        return "\(start.formatted(date: .abbreviated, time: .omitted)) - \(end.formatted(date: .abbreviated, time: .omitted))"
    }

    private var overviewMetricsCard: some View {
        DashboardCard {
            VStack(alignment: .leading, spacing: 14) {
                BrandSectionHeader(
                    kicker: "Overview",
                    title: "Signal coverage",
                    detail: "A quick native snapshot of the same news, weather, and market feeds exposed on web."
                )

                LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12)], spacing: 12) {
                    BrandMetricCard(
                        title: "Focus",
                        value: focusLabel,
                        detail: model.selectedCountry != nil || model.selectedSymbol != nil ? "Current active selection" : "No pinned country or symbol",
                        tone: nil
                    )
                    BrandMetricCard(
                        title: "Countries",
                        value: "\(uniqueCountryCount)",
                        detail: "Countries represented across loaded signals",
                        tone: nil
                    )
                    BrandMetricCard(
                        title: "Market coverage",
                        value: "\(model.marketQuotes.count) quotes",
                        detail: "Loaded watchlist observations",
                        tone: ClaritasPalette.darkGreen
                    )
                    BrandMetricCard(
                        title: "News window",
                        value: "\(model.news.count) items",
                        detail: newsCoverageLabel,
                        tone: nil
                    )
                    BrandMetricCard(
                        title: "Latest sync",
                        value: latestSyncLabel,
                        detail: "Most recent event loaded into the app",
                        tone: nil
                    )
                }
            }
        }
    }

    private var searchPreviewItems: [SearchPreviewItem] {
        let newsItems = filteredNews().prefix(2).map {
            SearchPreviewItem(
                id: "news-\($0.id)",
                kind: "News",
                title: $0.presentationTitle,
                detail: [($0.country_iso2 ?? "").uppercased(), shortDateTimeLabel($0.chronologyDate)]
                    .filter { !$0.isEmpty }
                    .joined(separator: " • ")
            )
        }

        let weatherItems = filteredWeather().prefix(2).map {
            SearchPreviewItem(
                id: "weather-\($0.id)",
                kind: "Weather",
                title: "\($0.country.uppercased()) • \(valueOrDash($0.temp_c))°C",
                detail: [$0.weather_main ?? "Weather", shortDateTimeLabel($0.observed_at)]
                    .filter { !$0.isEmpty }
                    .joined(separator: " • ")
            )
        }

        let marketTerm = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let marketItems = model.countryMarkets.filter {
            marketTerm.isEmpty || [$0.country, $0.country_name, $0.currency ?? "", $0.index_name ?? ""]
                .joined(separator: " ").lowercased().contains(marketTerm)
        }.prefix(2).map {
            SearchPreviewItem(
                id: "market-\($0.id)",
                kind: "Market regime",
                title: "\($0.country) • \($0.composite_change_percent.map { String(format: "%+.2f%%", $0) } ?? "—")",
                detail: "\($0.index_source ?? "Benchmark") \($0.index_change_percent.map { String(format: "%+.2f%%", $0) } ?? "—") • \($0.currency ?? "FX") \($0.fx_change_percent.map { String(format: "%+.2f%%", $0) } ?? "—")"
            )
        }

        return Array(newsItems + weatherItems + marketItems)
    }

    private var searchPreviewCard: some View {
        DashboardCard {
            VStack(alignment: .leading, spacing: 12) {
                BrandSectionHeader(
                    kicker: "Search",
                    title: "Cross-signal preview",
                    detail: "Matching results across news, weather, and markets."
                )

                if searchPreviewItems.isEmpty {
                    Text("No results match the current query.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                } else {
                    ForEach(searchPreviewItems) { item in
                        HStack(alignment: .top, spacing: 12) {
                            BrandPill(label: item.kind, tone: previewTone(for: item.kind))
                            VStack(alignment: .leading, spacing: 4) {
                                Text(item.title)
                                    .font(.subheadline.weight(.semibold))
                                Text(item.detail)
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            Spacer()
                        }
                        .padding(12)
                        .background(
                            ClaritasPalette.shellRaised(for: colorScheme),
                            in: RoundedRectangle(cornerRadius: 14)
                        )
                        .overlay(
                            RoundedRectangle(cornerRadius: 14)
                                .stroke(ClaritasPalette.shellBorder(for: colorScheme), lineWidth: 1)
                        )
                    }
                }
            }
        }
    }

    private var selectedSymbolQuote: MarketQuote? {
        guard let selectedSymbol = model.selectedSymbol else { return nil }
        return model.marketQuotes.first { $0.symbol.uppercased() == selectedSymbol.uppercased() }
    }

    private var relationCountry: String? {
        if let selected = model.selectedCountry?.uppercased(), !selected.isEmpty {
            return selected
        }
        if selectedSymbolQuote?.scope == "country",
           let country = selectedSymbolQuote?.country?.uppercased(), !country.isEmpty {
            return country
        }
        return nil
    }

    private var relatedWeather: CountryWeather? {
        guard let relationCountry else { return nil }
        return model.weather
            .filter { $0.country.uppercased() == relationCountry }
            .sorted { $0.observed_at > $1.observed_at }
            .first
    }

    private var relatedMarkets: [MarketQuote] {
        guard let relationCountry else { return [] }
        return model.marketQuotes
            .filter { $0.scope != "global" && $0.instrument_type != "macro" && ($0.country ?? "").uppercased() == relationCountry }
            .sorted { abs($0.percent_change ?? 0) > abs($1.percent_change ?? 0) }
    }

    private var relatedNews: [NewsItem] {
        guard let relationCountry else { return [] }
        return model.news
            .filter { $0.hasSubjectCountry(relationCountry) }
            .sorted { NewsChronology.precedes($0, $1, order: .newestFirst) }
    }

    private func valueOrDash(_ value: Double?) -> String {
        guard let value else { return "—" }
        return String(format: "%.2f", value)
    }

    private func changeLabel(_ quote: MarketQuote) -> String {
        guard let change = quote.change else { return "—" }
        let pct = quote.percent_change.map { String(format: "%.2f%%", $0) } ?? "—"
        return String(format: "%+.2f", change) + " · " + pct
    }

    private func changeColor(_ quote: MarketQuote) -> Color {
        guard let change = quote.change else { return ClaritasPalette.grey }
        if change > 0 { return ClaritasPalette.positiveText(for: colorScheme) }
        if change < 0 { return ClaritasPalette.negativeText(for: colorScheme) }
        return ClaritasPalette.grey
    }

    private func previewTone(for kind: String) -> Color {
        switch kind.lowercased() {
        case "news":
            return ClaritasPalette.darkBlue
        case "weather":
            return ClaritasPalette.brown
        default:
            return ClaritasPalette.darkGreen
        }
    }

    private var searchFieldBackground: Color {
        colorScheme == .dark ? ClaritasPalette.darkBlue.opacity(0.95) : Color.white.opacity(0.95)
    }

    private var searchFieldStroke: Color {
        colorScheme == .dark ? ClaritasPalette.beige.opacity(0.35) : ClaritasPalette.beige
    }

}

private struct SearchPreviewItem: Identifiable {
    let id: String
    let kind: String
    let title: String
    let detail: String
}

private struct ChartDateCount: Identifiable {
    let date: String
    let count: Int
    var id: String { date }
}

private struct LabeledCount: Identifiable {
    let label: String
    let count: Int
    var id: String { label }
}

private struct LabeledValue: Identifiable {
    let label: String
    let value: Double
    let detail: String
    var id: String { label }
}

private struct WeatherScatterPoint: Identifiable {
    let country: String
    let humidity: Double
    let temp: Double
    var id: String { country }
}

private struct WeatherTemperaturePoint: Identifiable {
    let country: String
    let actual: Double
    let apparent: Double?
    var id: String { country }
}

private struct WeatherForecastRiskPoint: Identifiable {
    let country: String
    let rainProbability: Double
    let windGust: Double
    var id: String { country }
}

private struct WeatherOperationalPoint: Identifiable {
    let weather: CountryWeather
    let score: Int
    let reasons: [String]
    var id: String { weather.country }
}

private struct CountryMarketSummary: Identifiable {
    let country: String
    let marketCode: String
    let marketName: String
    let symbolCount: Int
    let avgChange: Double
    let topSymbol: String
    let topMove: Double
    var id: String { country }
}

private struct MarketOption: Identifiable {
    let code: String
    let name: String
    var id: String { code }
}

struct NewsWorkspaceView: View {
    enum Sort: String, CaseIterable, Identifiable {
        case importance
        case newest
        case oldest
        case source

        static var allCases: [Sort] { [.newest, .oldest, .source] }
        var id: String { rawValue }
        var title: String {
            switch self {
            case .importance: return "Importance"
            case .newest: return "Latest"
            case .oldest: return "Oldest"
            case .source: return "Source"
            }
        }

        var serverSort: AppModel.NewsSortMode {
            self == .importance ? .importance : .newest
        }
    }

    @EnvironmentObject private var model: AppModel
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @State private var selectedTopic = ""
    @State private var query: String = ""
    @State private var sourceFilter: String = "all"
    @State private var countryScopeInput: String = ""
    @State private var imagesOnly: Bool = false
    @State private var sort: Sort = .newest
    @State private var loadMode: AppModel.NewsLoadMode = .recent
    @State private var showsFilters = false
    @State private var newsMapResetToken = 0
    @State private var isRefreshingNewsCoverage = false
    @State private var newsCoverageError: String?

    private var selectedNewsCountry: String? {
        guard let country = model.selectedCountry?.trimmingCharacters(in: .whitespacesAndNewlines).uppercased(),
              country.range(of: "^[A-Z]{2}$", options: .regularExpression) != nil else {
            return nil
        }
        return country
    }

    private var newsRequestKey: String {
        "\(loadMode.rawValue)|\(selectedNewsCountry ?? "global")|\(model.selectedNewsCategory)|\(sort.serverSort.rawValue)|\(searchQuery)"
    }

    private var searchQuery: String {
        query.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var loadedScopeMatchesSelection: Bool {
        model.newsLoadMode == loadMode
            && model.newsScopeCountry == selectedNewsCountry
            && model.newsScopeCategory == model.selectedNewsCategory
            && model.newsScopeSort == sort.serverSort
            && model.newsScopeQuery == searchQuery
    }

    private var newestLoadedStoryDate: Date? {
        model.news.compactMap(\.chronologyDate).max()
    }

    private var recentFeedLooksStale: Bool {
        guard loadMode == .recent, let newestLoadedStoryDate else { return false }
        return Date().timeIntervalSince(newestLoadedStoryDate) > 24 * 60 * 60
    }

    private var sourceOptions: [String] {
        let sources = Set(model.news.compactMap(newsSourceLabel))
        return Array(sources).sorted()
    }

    private var rows: [NewsItem] {
        guard loadedScopeMatchesSelection else { return [] }
        var filtered = model.news
        if !selectedTopic.isEmpty {
            filtered = filtered.filter { $0.tags.contains { $0.kind == "topic" && $0.code == selectedTopic } }
        }

        if sourceFilter != "all" {
            filtered = filtered.filter { (newsSourceLabel($0) ?? "").lowercased() == sourceFilter.lowercased() }
        }
        if imagesOnly {
            filtered = filtered.filter(newsHasImage)
        }

        let ordered: [NewsItem]
        switch sort {
        case .importance:
            ordered = filtered
        case .newest:
            ordered = NewsChronology.sorted(filtered, order: .newestFirst)
        case .oldest:
            ordered = NewsChronology.sorted(filtered, order: .oldestFirst)
        case .source:
            ordered = filtered.sorted {
                let lhs = newsSourceLabel($0) ?? ""
                let rhs = newsSourceLabel($1) ?? ""
                if lhs != rhs { return lhs < rhs }
                return NewsChronology.precedes($0, $1, order: .newestFirst)
            }
        }
        return ordered
    }

    private var timelineData: [ChartDateCount] {
        var counts: [String: Int] = [:]
        for item in rows {
            guard let key = item.chronologyDate.map(dateOnlyLabel) else { continue }
            counts[key, default: 0] += 1
        }
        return counts
            .map { ChartDateCount(date: $0.key, count: $0.value) }
            .sorted { $0.date < $1.date }
    }

    private var sourceData: [LabeledCount] {
        var counts: [String: Int] = [:]
        for item in rows {
            counts[newsSourceLabel(item) ?? "Unknown", default: 0] += 1
        }
        return counts
            .map { LabeledCount(label: $0.key, count: $0.value) }
            .sorted { $0.count > $1.count }
            .prefix(8)
            .map { $0 }
    }

    private var coverageLabel: String {
        let dates = rows.compactMap(\.chronologyDate).sorted()
        guard let start = dates.first, let end = dates.last else { return "No dated articles" }
        return "\(start.formatted(date: .abbreviated, time: .omitted)) - \(end.formatted(date: .abbreviated, time: .omitted))"
    }

    private var hasActiveFilters: Bool {
        model.selectedCountry != nil
            || model.selectedNewsCategory != NewsCategoryCatalog.allCode
            || !query.isEmpty
            || sourceFilter != "all"
            || imagesOnly
            || sort != .newest
    }

    private var hasLocalFilters: Bool {
        sourceFilter != "all" || imagesOnly || !selectedTopic.isEmpty
    }

    private var newsCoveragePoints: [CountryBubblePoint] {
        SignalMapDataBuilder.points(
            for: .news,
            region: .global,
            countryStats: model.countryStats,
            podcasts: model.podcasts,
            weather: model.weather,
            countryMarkets: model.countryMarkets,
            events: [],
            leadership: model.leadership,
            transport: nil
        )
    }

    var body: some View {
        BrandBackground {
            ScrollView {
                if horizontalSizeClass == .compact {
                    compactNewsContent
                } else {
                    regularNewsContent
                }
            }
            .refreshable { await refreshNewsWorkspace() }
        }
        .sheet(isPresented: $showsFilters) {
            NavigationStack {
                ScrollView {
                    filterPanel
                        .padding()
                }
                .background(ClaritasPalette.shellBackground(for: colorScheme))
                .navigationTitle("News filters")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    if hasActiveFilters {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Reset") { resetFilters() }
                        }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Done") { showsFilters = false }
                    }
                }
            }
            .presentationDetents([.medium, .large])
        }
        .onAppear {
            loadMode = model.newsLoadMode
            countryScopeInput = selectedNewsCountry ?? ""
        }
        .onChange(of: model.selectedCountry) { _ in
            countryScopeInput = selectedNewsCountry ?? ""
        }
        .task(id: newsRequestKey) {
            if model.news.isEmpty || !loadedScopeMatchesSelection {
                if !searchQuery.isEmpty {
                    do { try await Task.sleep(nanoseconds: 350_000_000) }
                    catch { return }
                }
                guard !Task.isCancelled else { return }
                await reloadNews()
            }
        }
        .task {
            if model.countryStats.isEmpty {
                await reloadNewsCoverage()
            }
        }
    }

    private var topicOptions: [(code: String, label: String, count: Int)] {
        guard loadedScopeMatchesSelection else { return [] }
        var counts: [String: Int] = [:]
        var labels: [String: String] = [:]
        for item in model.news {
            var seen = Set<String>()
            for tag in item.tags where tag.kind == "topic" && !tag.code.isEmpty {
                if seen.insert(tag.code).inserted { counts[tag.code, default: 0] += 1 }
                labels[tag.code] = tag.label
            }
        }
        return counts.map { (code: $0.key, label: labels[$0.key] ?? $0.key, count: $0.value) }
            .sorted { $0.count == $1.count ? $0.label < $1.label : $0.count > $1.count }
    }

    private var topicOverview: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Topics in loaded reporting")
                .font(.caption.weight(.semibold))
                .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
            Picker("Topic", selection: $selectedTopic) {
                Text("All topics").tag("")
                ForEach(topicOptions, id: \.code) { topic in
                    Text("\(topic.label) · \(topic.count)").tag(topic.code)
                }
            }
            .pickerStyle(.menu)
            .tint(ClaritasPalette.shellAccent(for: colorScheme))
            Text("\(rows.count) stories shown · \(sort.title) order")
                .font(.caption2)
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var compactNewsContent: some View {
        LazyVStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .center, spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(newsScopeTitle)
                        .font(.subheadline.weight(.semibold))
                    Text("\(rows.count) stories · \(coverageLabel)")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                Spacer(minLength: 0)
                Button { showsFilters = true } label: {
                    Image(systemName: hasActiveFilters ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease.circle")
                        .frame(width: ClaritasLayout.minimumTouchTarget, height: ClaritasLayout.minimumTouchTarget)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Filter news")
                Button { Task { await refreshNewsWorkspace() } } label: {
                    Image(systemName: "arrow.clockwise")
                        .frame(width: ClaritasLayout.minimumTouchTarget, height: ClaritasLayout.minimumTouchTarget)
                }
                .buttonStyle(.plain)
                .disabled(model.isRefreshingNews)
                .accessibilityLabel("Refresh news")
            }

            HStack(spacing: 8) {
                Picker("Load mode", selection: $loadMode) {
                    Text("Recent").tag(AppModel.NewsLoadMode.recent)
                    Text("Archive").tag(AppModel.NewsLoadMode.archive)
                }
                .pickerStyle(.segmented)
                Picker("News category", selection: Binding(get: { model.selectedNewsCategory }, set: { model.setNewsCategory($0) })) {
                    ForEach(model.newsCategoryOptions(mode: loadMode, country: selectedNewsCountry, query: searchQuery)) { category in
                        Text(category.label).tag(category.code)
                    }
                }
                .pickerStyle(.menu)
                .font(.caption.weight(.semibold))
                .frame(minHeight: ClaritasLayout.minimumTouchTarget)
            }

            if hasActiveFilters || !selectedTopic.isEmpty {
                HStack(spacing: 6) {
                    Text(activeNewsFilterSummary)
                        .lineLimit(2)
                    Spacer()
                    Button("Clear") { resetFilters() }
                        .frame(minHeight: ClaritasLayout.minimumTouchTarget)
                }
                .font(.caption)
                .foregroundStyle(ClaritasPalette.dataBlue(for: colorScheme))
            }

            if recentFeedLooksStale {
                Label("Latest loaded reporting is over a day old", systemImage: "clock.badge.exclamationmark")
                    .font(.caption2)
                    .foregroundStyle(ClaritasPalette.negativeText(for: colorScheme))
            }

            selectedRankedStoryPanel(compact: true)
            storyResults(compact: true)

            DisclosureGroup("Coverage map & feed details") {
                newsScopeBar
                newsCoverageMapCard(height: 224, compact: true)
            }
            .font(.caption)
            .padding(.vertical, 8)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
    }

    private var regularNewsContent: some View {
        VStack(spacing: 16) {
            BrandCard {
                VStack(alignment: .leading, spacing: 14) {
                    BrandSectionHeader(
                        kicker: "News",
                        title: selectedNewsCountry == nil ? "Global signal stream" : "\(newsScopeTitle) reporting",
                        detail: "Browse quality-checked publisher reporting. The map changes country scope; filters refine the server-loaded feed below."
                    )
                    HStack(spacing: 8) {
                        Picker("Load mode", selection: $loadMode) {
                            Text("Recent").tag(AppModel.NewsLoadMode.recent)
                            Text("Archive").tag(AppModel.NewsLoadMode.archive)
                        }
                        .pickerStyle(.segmented)
                        Button(model.isRefreshingNews ? "Refreshing…" : "Refresh") {
                            Task { await refreshNewsWorkspace() }
                        }
                        .buttonStyle(.bordered)
                        .disabled(model.isRefreshingNews)
                    }
                }
            }
            newsScopeBar
            newsCategorySelector
            selectedRankedStoryPanel(compact: false)
            DisclosureGroup("Search, sources & sorting") { filterPanel }
            storyPanel(compact: false)
            newsCoverageMapCard(height: 310, compact: false)
            analyticsPanels
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 24)
    }

    private var filterPanel: some View {
        BrandCard {
            VStack(alignment: .leading, spacing: 12) {
                Text("Filters")
                    .font(.headline)
                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                    TextField("Search reporting across sources", text: $query)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                }
                .padding(10)
                .background(ClaritasPalette.shellSurface(for: colorScheme), in: RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(ClaritasPalette.shellBorder(for: colorScheme), lineWidth: 1))
                topicOverview
                Picker("Source", selection: $sourceFilter) {
                    Text("All sources").tag("all")
                    ForEach(sourceOptions, id: \.self) { source in Text(source).tag(source) }
                }
                .pickerStyle(.menu)
                HStack(spacing: 10) {
                    TextField("Country scope · e.g. CN", text: $countryScopeInput)
                        .textInputAutocapitalization(.characters)
                        .autocorrectionDisabled()
                        .textFieldStyle(.roundedBorder)
                        .onSubmit { applyCountryScope() }
                        .accessibilityHint("Enter a two-letter country code, then choose Load country.")
                    Button("Load country", action: applyCountryScope)
                        .buttonStyle(.bordered)
                        .disabled(normalizedCountryScopeInput == nil)
                }
                Text("Search checks reporting on the server within this country, category and Recent/Archive window. Source and image filters apply to the loaded results.")
                    .font(.caption2)
                    .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                Text("Use quotes for exact phrases and -word to exclude. Search by topic, publisher, domain or provider.")
                    .font(.caption2)
                    .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                Toggle("Only articles with images", isOn: $imagesOnly)
                Picker("Sort", selection: $sort) {
                    ForEach(Sort.allCases) { sort in Text(sort.title).tag(sort) }
                }
                .pickerStyle(.segmented)
            }
        }
    }

    private var newsScopeBar: some View {
        HStack(spacing: 10) {
            Image(systemName: selectedNewsCountry == nil ? "globe" : "mappin.and.ellipse")
                .foregroundStyle(ClaritasPalette.shellAccent(for: colorScheme))
            VStack(alignment: .leading, spacing: 2) {
                Text(selectedNewsCountry == nil ? "GLOBAL NEWS SCOPE" : "COUNTRY NEWS SCOPE")
                    .font(.caption2.weight(.bold))
                    .tracking(0.8)
                    .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                Text(newsScopeTitle)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(ClaritasPalette.shellInk(for: colorScheme))
                Text(newsScopeStatus)
                    .font(.caption2)
                    .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                if loadedScopeMatchesSelection, let newestLoadedStoryDate {
                    Label(
                        "Newest story \(newestLoadedStoryDate.formatted(date: .abbreviated, time: .shortened))",
                        systemImage: recentFeedLooksStale ? "exclamationmark.triangle" : "clock"
                    )
                    .font(.caption2.weight(recentFeedLooksStale ? .semibold : .regular))
                    .foregroundStyle(recentFeedLooksStale
                        ? ClaritasPalette.negativeText(for: colorScheme)
                        : ClaritasPalette.shellMuted(for: colorScheme))
                }
            }
            Spacer(minLength: 4)
            if selectedNewsCountry != nil {
                Button("Global") {
                    countryScopeInput = ""
                    model.selectedCountry = nil
                }
                    .font(.caption.weight(.semibold))
                    .buttonStyle(.bordered)
            }
        }
        .padding(12)
        .background(ClaritasPalette.shellBackgroundElevated(for: colorScheme), in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(ClaritasPalette.shellBorder(for: colorScheme), lineWidth: 1))
    }

    private var newsCategorySelector: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(model.newsCategoryOptions(mode: loadMode, country: selectedNewsCountry, query: searchQuery)) { category in
                    let selected = model.selectedNewsCategory == category.code
                    Button {
                        model.setNewsCategory(category.code)
                    } label: {
                        HStack(spacing: 4) {
                            Text(category.label)
                            if let count = category.count {
                                Text("\(count)")
                                    .monospacedDigit()
                                    .opacity(0.72)
                            }
                        }
                            .font(.caption.weight(.semibold))
                            .padding(.horizontal, 12)
                            .frame(minHeight: ClaritasLayout.minimumTouchTarget)
                            .foregroundStyle(
                                selected
                                    ? ClaritasPalette.shellInk(for: colorScheme)
                                    : ClaritasPalette.shellMuted(for: colorScheme)
                            )
                            .background(
                                selected
                                    ? ClaritasPalette.shellHighlight(for: colorScheme)
                                    : ClaritasPalette.shellSurface(for: colorScheme),
                                in: Capsule()
                            )
                            .overlay(
                                Capsule().stroke(
                                    selected
                                        ? ClaritasPalette.shellAccent(for: colorScheme)
                                        : ClaritasPalette.shellBorder(for: colorScheme),
                                    lineWidth: 1
                                )
                            )
                    }
                    .buttonStyle(.plain)
                    .disabled(category.isKnownEmpty)
                    .accessibilityLabel("\(category.label) news")
                    .accessibilityValue(
                        "\(selected ? "Selected" : "Not selected")"
                        + (category.count.map { ", \($0) stories" } ?? "")
                    )
                }
            }
            .padding(.horizontal, 1)
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("News categories")
    }

    private func newsCoverageMapCard(height: CGFloat, compact: Bool) -> some View {
        BrandCard(title: "News coverage map", icon: "map") {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 3) {
                    Text("Assessed mapped reporting · trailing 30 days")
                        .font(.caption.weight(.semibold))
                    Text("Tap a country to load its full feed. The map window is stated separately from the Recent/Archive list window.")
                        .font(.caption2)
                        .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                }
                Spacer(minLength: 4)
                Button {
                    newsMapResetToken += 1
                } label: {
                    Image(systemName: "scope")
                }
                .buttonStyle(.bordered)
                .accessibilityLabel("Reset news map")
            }

            if newsCoveragePoints.isEmpty {
                VStack(spacing: 8) {
                    if isRefreshingNewsCoverage {
                        ProgressView()
                    } else {
                        Image(systemName: "map")
                            .font(.title2)
                    }
                    Text("Coverage map is waiting for assessed country totals.")
                        .font(.subheadline.weight(.semibold))
                    Text(newsCoverageError ?? "The story feed remains available below while coverage totals refresh.")
                        .font(.caption)
                        .foregroundStyle(newsCoverageError == nil ? Color.secondary : ClaritasPalette.negativeText(for: colorScheme))
                        .multilineTextAlignment(.center)
                    Button(isRefreshingNewsCoverage ? "Refreshing…" : "Retry coverage") {
                        Task { await reloadNewsCoverage() }
                    }
                    .buttonStyle(.bordered)
                    .disabled(isRefreshingNewsCoverage)
                }
                .frame(maxWidth: .infinity, minHeight: min(height, 190))
            } else {
                NativeSignalMap(
                    points: newsCoveragePoints,
                    events: [],
                    mode: .news,
                    mapRegion: .global,
                    compactPresentation: compact,
                    selectedCountry: selectedNewsCountry,
                    comparisonCountry: nil,
                    pinnedCountry: nil,
                    featuredCountry: newsCoveragePoints.first?.iso,
                    transportEntities: [],
                    resetToken: newsMapResetToken,
                    onSelectCountry: { iso in
                        countryScopeInput = iso.uppercased()
                        model.selectedCountry = iso.uppercased()
                    },
                    onSelectEvent: { _ in }
                )
                .frame(height: height)
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(ClaritasPalette.shellBorderStrong(for: colorScheme), lineWidth: 1))

                HStack {
                    Label("\(newsCoveragePoints.count) mapped countries", systemImage: "globe")
                    Spacer()
                    Text("Pinch to zoom · tap a country")
                }
                .font(.caption2)
                .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                if let newsCoverageError {
                    Label("Coverage refresh failed: \(newsCoverageError)", systemImage: "exclamationmark.triangle")
                        .font(.caption2)
                        .foregroundStyle(ClaritasPalette.negativeText(for: colorScheme))
                }
            }
        }
    }

    @ViewBuilder
    private func storyResults(compact: Bool) -> some View {
        if let error = model.newsLoadError, !error.isEmpty, !model.isRefreshingNews {
            VStack(spacing: 10) {
                Label("News could not be loaded", systemImage: "exclamationmark.triangle")
                    .font(.headline)
                    .foregroundStyle(ClaritasPalette.negativeText(for: colorScheme))
                Text(error)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                Button("Retry this scope") { Task { await reloadNews() } }
                    .buttonStyle(.borderedProminent)
            }
            .frame(maxWidth: .infinity, minHeight: 150)
            .padding()
            .brandGlass(cornerRadius: 12)
        } else if !loadedScopeMatchesSelection || (model.isRefreshingNews && model.news.isEmpty) {
            VStack(spacing: 10) {
                ProgressView()
                Text("Loading \(newsScopeTitle) reporting")
                    .font(.subheadline.weight(.semibold))
                Text("The previous scope is hidden so it cannot be mistaken for the selected feed.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity, minHeight: 150)
            .padding()
            .brandGlass(cornerRadius: 12)
        } else if rows.isEmpty {
            newsEmptyState
        } else {
            NewsListView(items: rows, compact: compact, selectedItemID: model.selectedNewsItemID) { iso in
                model.selectedCountry = iso.uppercased()
            }
            if loadedScopeMatchesSelection && model.newsHasMore {
                Button {
                    Task { await model.loadMoreNews() }
                } label: {
                    HStack(spacing: 8) {
                        if model.isLoadingMoreNews { ProgressView().controlSize(.small) }
                        Text(model.isLoadingMoreNews ? "Loading stories…" : "Load more stories")
                    }
                    .font(.caption.weight(.semibold))
                    .frame(maxWidth: .infinity, minHeight: ClaritasLayout.minimumTouchTarget)
                }
                .buttonStyle(.plain)
                .disabled(model.isLoadingMoreNews)
            }
            if let error = model.newsLoadMoreError {
                Text(error)
                    .font(.caption)
                    .foregroundStyle(ClaritasPalette.negativeText(for: colorScheme))
                    .accessibilityLabel("More stories could not be loaded. \(error)")
            }
        }
    }

    private var newsEmptyState: some View {
        VStack(spacing: 10) {
            Image(systemName: hasLocalFilters ? "line.3.horizontal.decrease.circle" : "newspaper")
                .font(.title2)
                .foregroundStyle(ClaritasPalette.shellAccent(for: colorScheme))
            Text(hasLocalFilters ? "No stories match these filters" : !searchQuery.isEmpty ? "No reporting matches this search" : "No stories in this window")
                .font(.headline)
            Text(newsEmptyExplanation)
                .font(.caption)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
            HStack(spacing: 8) {
                if hasLocalFilters {
                    Button("Clear filters") { clearLocalFilters() }
                        .buttonStyle(.borderedProminent)
                } else if !searchQuery.isEmpty {
                    Button("Clear search") { query = "" }
                        .buttonStyle(.borderedProminent)
                    if loadMode == .recent {
                        Button("Check archive") { loadMode = .archive }
                            .buttonStyle(.bordered)
                    }
                } else if loadMode == .recent {
                    Button("Check archive") { loadMode = .archive }
                        .buttonStyle(.borderedProminent)
                } else {
                    Button("Refresh") { Task { await refreshNewsWorkspace() } }
                        .buttonStyle(.borderedProminent)
                }
                if selectedNewsCountry != nil {
                    Button("View global") { model.selectedCountry = nil }
                        .buttonStyle(.bordered)
                }
            }
        }
        .frame(maxWidth: .infinity, minHeight: 170)
        .padding()
        .brandGlass(cornerRadius: 12)
    }

    private var newsEmptyExplanation: String {
        if hasLocalFilters {
            return "The server returned stories for \(newsScopeTitle), but none match the filters currently applied on this device."
        }
        if !searchQuery.isEmpty {
            return "No reporting matched “\(searchQuery)” in \(newsScopeTitle) and this window. Try another phrase, check the archive, or change country or category."
        }
        if selectedNewsCountry != nil, loadMode == .recent {
            return "No quality-checked recent reporting was returned for \(newsScopeTitle). This is a verified empty result, not a map failure; the archive may contain older coverage."
        }
        return "No quality-checked reporting was returned for \(newsScopeTitle) in the selected window. Try refreshing or changing scope."
    }

    private var newsScopeTitle: String {
        guard let country = selectedNewsCountry else { return "Global" }
        let name = Locale(identifier: "en_US").localizedString(forRegionCode: country) ?? country
        return "\(name) (\(country))"
    }

    private var activeNewsFilterSummary: String {
        var labels: [String] = []
        if model.selectedNewsCategory != NewsCategoryCatalog.allCode {
            labels.append(NewsCategoryCatalog.label(for: model.selectedNewsCategory))
        }
        if let country = model.selectedCountry?.uppercased() {
            labels.append("Country \(country)")
        }
        if !searchQuery.isEmpty {
            labels.append("Search: \(searchQuery)")
        }
        if sourceFilter != "all" || imagesOnly {
            labels.append("Local filters")
        }
        if sort != .newest {
            labels.append(sort.title)
        }
        return labels.isEmpty ? "Filtered news" : labels.joined(separator: " · ")
    }

    private var newsScopeStatus: String {
        if model.isRefreshingNews {
            return "Loading \(loadMode.rawValue) reporting for this scope…"
        }
        if let error = model.newsLoadError, !error.isEmpty, !loadedScopeMatchesSelection {
            return "This scope could not be loaded. Retry below."
        }
        if !loadedScopeMatchesSelection {
            return "Waiting to load \(loadMode.rawValue) reporting for this scope…"
        }
        if let total = model.newsPageTotal, total > model.news.count {
            return "\(model.news.count) of \(total) matching \(loadMode.rawValue) stories loaded · refine search to dive deeper"
        }
        return "\(model.news.count) matching \(loadMode.rawValue) stories loaded from the server"
    }

    private var normalizedCountryScopeInput: String? {
        let country = countryScopeInput.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard country.range(of: "^[A-Z]{2}$", options: .regularExpression) != nil else { return nil }
        return country
    }

    private func applyCountryScope() {
        guard let country = normalizedCountryScopeInput else { return }
        countryScopeInput = country
        model.selectedCountry = country
    }

    private func reloadNews() async {
        await model.refreshNews(
            mode: loadMode,
            country: selectedNewsCountry,
            category: model.selectedNewsCategory,
            sort: sort.serverSort,
            query: searchQuery
        )
    }

    private func reloadNewsCoverage() async {
        guard !isRefreshingNewsCoverage else { return }
        isRefreshingNewsCoverage = true
        newsCoverageError = nil
        defer { isRefreshingNewsCoverage = false }
        do {
            model.countryStats = try await model.api.fetchCountryStats(days: 30)
        } catch {
            newsCoverageError = error.localizedDescription
        }
    }

    private func refreshNewsWorkspace() async {
        async let stories: Void = reloadNews()
        async let coverage: Void = reloadNewsCoverage()
        _ = await (stories, coverage)
    }

    private func clearLocalFilters() {
        selectedTopic = ""
        query = ""
        sourceFilter = "all"
        imagesOnly = false
        sort = .newest
    }

    private var analyticsPanels: some View {
        Group {
            if !timelineData.isEmpty || !sourceData.isEmpty {
                HStack(alignment: .top, spacing: 12) {
                    BrandCard {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("Timeline").font(.headline)
                            Chart(timelineData) { item in
                                LineMark(x: .value("Date", item.date), y: .value("Stories", item.count))
                                    .foregroundStyle(ClaritasPalette.dataBlue(for: colorScheme))
                            }
                            .frame(height: 180)
                        }
                    }
                    BrandCard {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("Top sources").font(.headline)
                            Chart(sourceData) { item in
                                BarMark(x: .value("Source", item.label), y: .value("Stories", item.count))
                                    .foregroundStyle(ClaritasPalette.positiveText(for: colorScheme))
                            }
                            .frame(height: 180)
                        }
                    }
                }
            }
        }
    }

    private func storyPanel(compact: Bool) -> some View {
        BrandCard {
            VStack(alignment: .leading, spacing: 12) {
                Text("Stories")
                    .font(.headline)
                topicOverview
                storyResults(compact: compact)
            }
        }
    }

    @ViewBuilder
    private func selectedRankedStoryPanel(compact: Bool) -> some View {
        if let item = model.selectedNewsItem,
           model.selectedNewsItemID == item.id {
            BrandCard(title: "Selected report", icon: "scope") {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text("Opened from another view or device; this report may be cached. Its source link and event evidence remain available below.")
                            .font(.caption)
                            .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                        Spacer(minLength: 4)
                        Button("Dismiss") {
                            model.selectNewsItem(nil)
                        }
                        .font(.caption.weight(.semibold))
                        .buttonStyle(.bordered)
                    }
                    NewsListView(
                        items: [item],
                        compact: compact,
                        selectedItemID: item.id,
                        onSelectCountry: { iso in
                            model.selectedCountry = iso.uppercased()
                        }
                    )
                }
            }
        }
    }

    private func resetFilters() {
        clearLocalFilters()
        countryScopeInput = ""
        model.setNewsCategory(NewsCategoryCatalog.allCode)
        model.selectedCountry = nil
    }
}

struct WeatherWorkspaceView: View {
    enum Sort: String, CaseIterable, Identifiable {
        case latest
        case hottest
        case coldest
        case humidity

        var id: String { rawValue }
        var title: String { rawValue.capitalized }
    }

    @EnvironmentObject private var model: AppModel
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @State private var query: String = ""
    @State private var conditionFilter: String = "all"
    @State private var countryFilter: String = ""
    @State private var minTempText: String = ""
    @State private var humidityFloorText: String = ""
    @State private var sort: Sort = .latest

    private var conditionOptions: [String] {
        let values = Set(model.weather.compactMap { $0.weather_main?.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty })
        return Array(values).sorted()
    }

    private var rows: [CountryWeather] {
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let minTemp = Double(minTempText)
        let humidityFloor = Double(humidityFloorText)
        var filtered = model.weather

        if let selectedCountry = model.selectedCountry?.uppercased(), !selectedCountry.isEmpty {
            filtered = filtered.filter { $0.country.uppercased() == selectedCountry }
        }
        if conditionFilter != "all" {
            filtered = filtered.filter { ($0.weather_main ?? "").caseInsensitiveCompare(conditionFilter) == .orderedSame }
        }
        let typedCountry = countryFilter.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        if !typedCountry.isEmpty {
            filtered = filtered.filter { $0.country.uppercased().contains(typedCountry) }
        }
        if let minTemp {
            filtered = filtered.filter { ($0.temp_c ?? -999) >= minTemp }
        }
        if let humidityFloor {
            filtered = filtered.filter { ($0.humidity ?? -1) >= humidityFloor }
        }
        if !term.isEmpty {
            filtered = filtered.filter { row in
                [
                    row.country,
                    row.weather_main ?? "",
                    row.weather_desc ?? "",
                    row.source_name ?? ""
                ]
                .joined(separator: " ")
                .lowercased()
                .contains(term)
            }
        }

        switch sort {
        case .latest:
            return filtered.sorted { $0.observed_at > $1.observed_at }
        case .hottest:
            return filtered.sorted { ($0.temp_c ?? -999) > ($1.temp_c ?? -999) }
        case .coldest:
            return filtered.sorted { ($0.temp_c ?? 999) < ($1.temp_c ?? 999) }
        case .humidity:
            return filtered.sorted { ($0.humidity ?? -1) > ($1.humidity ?? -1) }
        }
    }

    private var temperatureLeaders: [WeatherTemperaturePoint] {
        rows
            .filter { $0.temp_c != nil }
            .sorted { abs(($0.temp_c ?? 20) - 20) > abs(($1.temp_c ?? 20) - 20) }
            .prefix(12)
            .map {
                WeatherTemperaturePoint(
                    country: $0.country.uppercased(),
                    actual: $0.temp_c ?? 0,
                    apparent: $0.apparent_temp_c
                )
            }
    }

    private var forecastRiskRows: [WeatherForecastRiskPoint] {
        rows.compactMap { row in
            guard let forecast = row.forecast?.first else { return nil }
            return WeatherForecastRiskPoint(
                country: row.country.uppercased(),
                rainProbability: forecast.precipitation_probability ?? 0,
                windGust: forecast.wind_gust ?? forecast.wind_speed ?? 0
            )
        }
        .sorted { max($0.rainProbability, $0.windGust * 5) > max($1.rainProbability, $1.windGust * 5) }
        .prefix(12)
        .map { $0 }
    }

    private var operationalRows: [WeatherOperationalPoint] {
        rows.map { row in
            let forecast = row.forecast?.first
            let alerts = row.alert_count ?? 0
            let providerAQI = row.air_quality?.provider_aqi
            let otherAQI = row.air_quality?.european_aqi ?? row.air_quality?.us_aqi
            let heat = max(0, (row.temp_c ?? 30) - 30) * 3
            let cold = max(0, 5 - (row.temp_c ?? 5)) * 2
            let wind = max(0, (row.wind_gust ?? row.wind_speed ?? 10) - 10) * 2
            let rain = max(0, (forecast?.precipitation_probability ?? 50) - 50) * 0.35
            let air: Double
            if let providerAQI {
                air = max(0.0, providerAQI - 2.0) * 12.0
            } else if let otherAQI {
                air = max(0.0, otherAQI - 50.0) * 0.4
            } else {
                air = 0.0
            }
            let temperatureRisk = max(heat, cold)
            let alertRisk = Double(alerts * 35)
            let rawScore = temperatureRisk + wind + rain + air + alertRisk
            let score = min(100, Int(rawScore.rounded()))
            let reasons: [String?] = [
                alerts > 0 ? "\(alerts) active official alert\(alerts == 1 ? "" : "s")" : nil,
                (row.temp_c ?? 0) >= 35 ? "extreme heat \(compactNumber(row.temp_c))°C" : nil,
                (row.temp_c ?? 99) <= 0 ? "freezing \(compactNumber(row.temp_c))°C" : nil,
                (row.wind_gust ?? row.wind_speed ?? 0) >= 15 ? "gust \(compactNumber(row.wind_gust ?? row.wind_speed)) m/s" : nil,
                (forecast?.precipitation_probability ?? 0) >= 60 ? "\(compactNumber(forecast?.precipitation_probability))% rain risk" : nil,
                air > 0 ? "air quality \(row.air_quality?.label ?? "elevated")" : nil
            ]
            return WeatherOperationalPoint(weather: row, score: score, reasons: reasons.compactMap { $0 })
        }
        .sorted { $0.score > $1.score || ($0.score == $1.score && ($0.weather.temp_c ?? -999) > ($1.weather.temp_c ?? -999)) }
    }

    private var scatterRows: [WeatherScatterPoint] {
        rows.compactMap { row in
            guard let humidity = row.humidity, let temp = row.temp_c else { return nil }
            return WeatherScatterPoint(country: row.country.uppercased(), humidity: humidity, temp: temp)
        }
    }

    private var hottestLabel: String {
        guard let hottest = rows.max(by: { ($0.temp_c ?? -999) < ($1.temp_c ?? -999) }) else { return "—" }
        return "\(hottest.country.uppercased()) • \(compactNumber(hottest.temp_c))°C"
    }

    private var officialAlertCount: Int {
        rows.reduce(0) { $0 + ($1.alert_count ?? 0) }
    }

    private var highRainRiskCount: Int {
        rows.filter { ($0.forecast?.first?.precipitation_probability ?? 0) >= 70 }.count
    }

    private var elevatedAirCount: Int {
        rows.filter { row in
            if let provider = row.air_quality?.provider_aqi { return provider >= 4 }
            return (row.air_quality?.european_aqi ?? row.air_quality?.us_aqi ?? 0) > 75
        }.count
    }

    var body: some View {
        BrandBackground {
            ScrollView {
                LazyVStack(spacing: 12) {

                    BrandCard {
                        VStack(alignment: .leading, spacing: 14) {
                            BrandSectionHeader(
                                kicker: "Weather",
                                title: "Country weather operations",
                                detail: "Current conditions, five-day forecast risk, air quality and official alert context from representative country points."
                            )

                            PhoneDetailSection("\(officialAlertCount) alerts · \(highRainRiskCount) rain risk · \(elevatedAirCount) air quality") {
                                LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12)], spacing: 12) {
                                    BrandMetricCard(title: "Rows", value: "\(rows.count)", detail: "Country snapshots in scope", tone: nil)
                                    BrandMetricCard(title: "Hottest", value: hottestLabel, detail: "Highest observed temperature", tone: ClaritasPalette.brown)
                                    BrandMetricCard(title: "Official alerts", value: "\(officialAlertCount)", detail: "Active mapped notices", tone: officialAlertCount > 0 ? .orange : nil)
                                    BrandMetricCard(title: "Rain risk", value: "\(highRainRiskCount)", detail: "Countries at 70%+ next-day probability", tone: nil)
                                    BrandMetricCard(title: "Air quality", value: "\(elevatedAirCount)", detail: "Countries above operational threshold", tone: elevatedAirCount > 0 ? ClaritasPalette.brown : nil)
                                }
                            }

                            Link(destination: URL(string: "https://openweathermap.org/")!) {
                                HStack(spacing: 8) {
                                    AsyncImage(url: URL(string: "https://openweathermap.org/themes/openweathermap/assets/img/logo_white_cropped.png")) { phase in
                                        if case .success(let image) = phase {
                                            image.resizable().scaledToFit()
                                        } else {
                                            Image(systemName: "cloud.sun.fill").foregroundStyle(.white)
                                        }
                                    }
                                    .frame(width: 76, height: 24)
                                    Text("Weather data provided by OpenWeather")
                                        .font(.caption.weight(.semibold))
                                        .foregroundStyle(.white)
                                }
                                .padding(.horizontal, 10)
                                .padding(.vertical, 7)
                                .background(Color.black.opacity(0.88), in: RoundedRectangle(cornerRadius: 10))
                            }

                            Button(model.isRefreshingWeather ? "Refreshing…" : "Refresh weather now") {
                                Task { await model.refreshWeatherNow() }
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(ClaritasPalette.positiveText(for: colorScheme))
                            .disabled(model.isRefreshingWeather)
                        }
                    }

                    PhoneDetailSection("Weather filters & sorting") {
                        BrandCard {
                            VStack(alignment: .leading, spacing: 12) {
                                Text("Filters")
                                    .font(.headline)

                                HStack(spacing: 8) {
                                    Image(systemName: "magnifyingglass")
                                        .foregroundStyle(.secondary)
                                    TextField("Search country, condition, or source", text: $query)
                                        .textInputAutocapitalization(.never)
                                        .autocorrectionDisabled()
                                }
                                .padding(10)
                                .background(ClaritasPalette.shellSurface(for: colorScheme), in: RoundedRectangle(cornerRadius: 12))
                                .overlay(
                                    RoundedRectangle(cornerRadius: 12)
                                        .stroke(ClaritasPalette.shellBorder(for: colorScheme), lineWidth: 1)
                                )

                                HStack(spacing: 10) {
                                    Picker("Condition", selection: $conditionFilter) {
                                        Text("All conditions").tag("all")
                                        ForEach(conditionOptions, id: \.self) { condition in
                                            Text(condition).tag(condition)
                                        }
                                    }
                                    .pickerStyle(.menu)

                                    TextField("Country", text: $countryFilter)
                                        .textInputAutocapitalization(.characters)
                                        .autocorrectionDisabled()
                                        .textFieldStyle(.roundedBorder)
                                }

                                HStack(spacing: 10) {
                                    TextField("Min temp °C", text: $minTempText)
                                        .keyboardType(.numbersAndPunctuation)
                                        .textFieldStyle(.roundedBorder)
                                    TextField("Min humidity %", text: $humidityFloorText)
                                        .keyboardType(.numbersAndPunctuation)
                                        .textFieldStyle(.roundedBorder)
                                }

                                Picker("Sort", selection: $sort) {
                                    ForEach(Sort.allCases) { sort in
                                        Text(sort.title).tag(sort)
                                    }
                                }
                                .pickerStyle(.segmented)
                            }
                        }
                    }

                    if horizontalSizeClass == .compact {
                        snapshotsPanel
                    }

                    PhoneDetailSection("Global exception ranking") {
                        if !operationalRows.isEmpty {
                            BrandCard {
                                VStack(alignment: .leading, spacing: 10) {
                                    Text("Global exception ranking")
                                        .font(.headline)
                                    Text("A transparent operational score combines alerts, temperature, wind, next-day rain probability and air quality.")
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                    ForEach(operationalRows.prefix(12)) { point in
                                        let index = operationalRows.firstIndex(where: { $0.id == point.id }) ?? 0
                                        Button {
                                            model.selectedCountry = point.weather.country.uppercased()
                                        } label: {
                                            HStack(alignment: .top, spacing: 10) {
                                                Text("\(index + 1)")
                                                    .font(.caption.weight(.bold))
                                                    .frame(width: 26, height: 26)
                                                    .background(ClaritasPalette.shellSurface(for: colorScheme), in: Circle())
                                                VStack(alignment: .leading, spacing: 3) {
                                                    Text("\(point.weather.country.uppercased()) · \(compactNumber(point.weather.temp_c))°C")
                                                        .font(.subheadline.weight(.semibold))
                                                    Text(point.reasons.isEmpty ? "No material operational threshold" : point.reasons.joined(separator: " · "))
                                                        .font(.caption)
                                                        .foregroundStyle(.secondary)
                                                }
                                                Spacer()
                                                Text("\(point.score)/100")
                                                    .font(.subheadline.weight(.semibold).monospacedDigit())
                                                    .foregroundStyle(point.score >= 50 ? Color.orange : Color.secondary)
                                            }
                                            .padding(.vertical, 6)
                                        }
                                        .buttonStyle(.plain)
                                        if point.id != operationalRows.prefix(12).last?.id { Divider().opacity(0.2) }
                                    }
                                }
                            }
                        }
                    }

                    PhoneDetailSection("Weather analysis & forecasts") {
                        if !temperatureLeaders.isEmpty || !scatterRows.isEmpty || !forecastRiskRows.isEmpty {
                            VStack(spacing: 12) {
                                BrandCard {
                                    VStack(alignment: .leading, spacing: 10) {
                                        Text("Largest temperature departures")
                                            .font(.headline)
                                        Text("Actual and perceived temperature, ranked by distance from a 20°C reference.")
                                            .font(.caption)
                                            .foregroundStyle(.secondary)
                                        Chart(temperatureLeaders) { item in
                                            BarMark(
                                                x: .value("Country", item.country),
                                                y: .value("Temperature", item.actual)
                                            )
                                            .foregroundStyle(ClaritasPalette.brown)
                                            if let apparent = item.apparent {
                                                PointMark(
                                                    x: .value("Country", item.country),
                                                    y: .value("Feels like", apparent)
                                                )
                                                .foregroundStyle(ClaritasPalette.dataBlue(for: colorScheme))
                                            }
                                        }
                                        .frame(height: 180)
                                    }
                                }

                                BrandCard {
                                    VStack(alignment: .leading, spacing: 10) {
                                        Text("Temp vs humidity")
                                            .font(.headline)
                                        Text("Each point is a representative country observation, not a national average.")
                                            .font(.caption)
                                            .foregroundStyle(.secondary)
                                        Chart(scatterRows) { item in
                                            PointMark(
                                                x: .value("Humidity", item.humidity),
                                                y: .value("Temperature", item.temp)
                                            )
                                            .foregroundStyle(ClaritasPalette.dataBlue(for: colorScheme))
                                        }
                                        .frame(height: 180)
                                    }
                                }

                                if !forecastRiskRows.isEmpty {
                                    BrandCard {
                                        VStack(alignment: .leading, spacing: 10) {
                                            Text("Next-day rain and gust exposure")
                                                .font(.headline)
                                            Text("Separate scales keep precipitation probability and forecast maximum wind gust comparable.")
                                                .font(.caption)
                                                .foregroundStyle(.secondary)
                                            Text("Precipitation probability · %")
                                                .font(.caption.weight(.semibold))
                                            Chart(forecastRiskRows) { item in
                                                BarMark(
                                                    x: .value("Country", item.country),
                                                    y: .value("Rain probability", item.rainProbability)
                                                )
                                                .foregroundStyle(ClaritasPalette.dataBlue(for: colorScheme).opacity(0.65))
                                            }
                                            .chartYScale(domain: 0...100)
                                            .frame(height: 130)
                                            Text("Maximum wind gust · m/s")
                                                .font(.caption.weight(.semibold))
                                            Chart(forecastRiskRows) { item in
                                                BarMark(
                                                    x: .value("Country", item.country),
                                                    y: .value("Wind gust", item.windGust)
                                                )
                                                .foregroundStyle(Color.orange)
                                            }
                                            .frame(height: 130)
                                        }
                                    }
                                }
                            }
                        }
                    }

                    if horizontalSizeClass != .compact {
                        snapshotsPanel
                    }
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 24)
            }
        }
        .task { await model.loadOptionalContext("weather") }
    }

    private var snapshotsPanel: some View {
        BrandCard {
            VStack(alignment: .leading, spacing: 12) {
                Text("Snapshots")
                    .font(.headline)
                WeatherListView(
                    items: rows,
                    minTemp: $minTempText,
                    isRefreshing: model.isRefreshingWeather,
                    onRefresh: { Task { await model.refreshWeatherNow() } },
                    onSelectCountry: { iso in model.selectedCountry = iso },
                    showsControls: false
                )
            }
        }
    }
}

struct MarketsWorkspaceView: View {
    var scopedToSelection = false
    @EnvironmentObject private var model: AppModel
    @Environment(\.colorScheme) private var colorScheme
    @State private var query = ""
    @State private var topicOverview: IntelligenceOverview?
    private var relatedEvents: [IntelligenceEvent] {
        scopeRelatedEvents(topic: "markets", country: scopedToSelection ? model.selectedCountry : nil, overview: topicOverview, fallback: model.intelligenceOverview)
    }

    private var rows: [CountryMarketOverview] {
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return model.countryMarkets
            .filter { !scopedToSelection || model.selectedCountry == nil || $0.country.uppercased() == model.selectedCountry?.uppercased() }
            .filter { row in
                term.isEmpty || [row.country, row.country_name, row.currency ?? "", row.index_name ?? ""]
                    .joined(separator: " ").lowercased().contains(term)
            }
            .sorted { abs($0.composite_change_percent ?? 0) > abs($1.composite_change_percent ?? 0) }
    }

    private var selected: CountryMarketOverview? {
        guard let country = model.selectedCountry?.uppercased() else { return rows.first }
        return model.countryMarkets.first { $0.country.uppercased() == country } ?? rows.first
    }

    private var indexRows: [CountryMarketOverview] {
        rows
            .filter { $0.index_change_percent != nil }
            .sorted { abs($0.index_change_percent ?? 0) > abs($1.index_change_percent ?? 0) }
            .prefix(14)
            .map { $0 }
    }

    private var fxRows: [CountryMarketOverview] {
        rows
            .filter { $0.currency != "EUR" && $0.fx_change_percent != nil }
            .sorted { abs($0.fx_change_percent ?? 0) > abs($1.fx_change_percent ?? 0) }
            .prefix(14)
            .map { $0 }
    }

    private var relationshipRows: [CountryMarketOverview] {
        rows.filter { $0.currency != "EUR" && $0.index_change_percent != nil && $0.fx_change_percent != nil }
    }

    private var macroRows: [CountryMarketOverview] {
        rows
            .filter { $0.gdp_growth != nil }
            .sorted { abs($0.gdp_growth ?? 0) > abs($1.gdp_growth ?? 0) }
            .prefix(20)
            .map { $0 }
    }

    private var fredCommodityRows: [MarketQuote] {
        model.marketQuotes
            .filter { $0.source_name == "fred" && $0.instrument_type == "commodity" }
            .sorted { ($0.company_name ?? $0.symbol) < ($1.company_name ?? $1.symbol) }
    }

    var body: some View {
        BrandBackground {
            ScrollView {
                LazyVStack(spacing: 12) {

                    if !relatedEvents.isEmpty {
                        BrandCard {
                            DisclosureGroup("Related market reporting · \(relatedEvents.count)") {
                            VStack(alignment: .leading, spacing: 10) {
                                Text("Developments in this market topic and country/time scope; reporting does not by itself explain a price move.")
                                    .font(.caption2).foregroundStyle(.secondary)
                                ForEach(relatedEvents.prefix(8)) { event in
                                    Button { model.selectIntelligenceEvent(event) } label: {
                                        VStack(alignment: .leading, spacing: 4) {
                                            Text(event.title).font(.subheadline.weight(.semibold))
                                            Text(event.summary).font(.caption).foregroundStyle(.secondary).lineLimit(3)
                                        }.frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 6)
                                    }.buttonStyle(.plain)
                                }
                            }
                            }
                        }
                    }

                    BrandCard {
                        VStack(alignment: .leading, spacing: 14) {
                            BrandSectionHeader(
                                kicker: "Markets",
                                title: model.selectedCountry.flatMap { scopedToSelection ? Locale.current.localizedString(forRegionCode: $0) : nil }.map { "\($0) markets & economy" } ?? "Global economy and market regimes",
                                detail: "OECD national benchmarks, ECB daily currency rates, World Bank annual macro context and SEC primary events."
                            )
                            PhoneDetailSection("\(rows.count) countries · market coverage details") {
                                LazyVGrid(columns: [GridItem(.adaptive(minimum: 140), spacing: 12)], spacing: 12) {
                                    BrandMetricCard(title: "Countries", value: "\(rows.count)", detail: "Mapped regimes", tone: nil)
                                    BrandMetricCard(title: "Benchmarks", value: "\(rows.filter { $0.index_change_percent != nil }.count)", detail: "National index series", tone: ClaritasPalette.darkGreen)
                                    BrandMetricCard(title: "ECB FX", value: "\(rows.filter { $0.fx_change_percent != nil }.count)", detail: "Currencies vs EUR", tone: nil)
                                    BrandMetricCard(title: "Macro", value: "\(rows.filter { $0.gdp_growth != nil || $0.inflation != nil }.count)", detail: "World Bank profiles", tone: nil)
                                    BrandMetricCard(title: "SEC 7d", value: "\(rows.reduce(0) { $0 + $1.filing_count_7d })", detail: "Mapped filings", tone: nil)
                                }
                            }
                            HStack {
                                TextField("Search country, currency or index", text: $query)
                                    .textFieldStyle(.roundedBorder)
                                Button(model.isRefreshingMarketQuotes ? "Refreshing…" : "Refresh") {
                                    Task { await model.refreshMarketQuotes() }
                                }
                                .buttonStyle(.borderedProminent)
                                .tint(ClaritasPalette.positiveText(for: colorScheme))
                                .disabled(model.isRefreshingMarketQuotes)
                            }
                        }
                    }

                    PhoneDetailSection("Charts & market analysis") {
                        if !indexRows.isEmpty { BrandCard {
                            VStack(alignment: .leading, spacing: 10) {
                                Text("Largest national benchmark moves")
                                    .font(.headline)
                                Chart(indexRows) { row in
                                    BarMark(x: .value("Country", row.country), y: .value("Monthly change", row.index_change_percent ?? 0))
                                        .foregroundStyle((row.index_change_percent ?? 0) >= 0 ? ClaritasPalette.positiveText(for: colorScheme) : ClaritasPalette.negativeText(for: colorScheme))
                                }
                                .frame(height: 220)
                                Text("National share-price indices; latest month-over-month change, not a live quote.")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                        } }

                        BrandCard {
                            VStack(alignment: .leading, spacing: 10) {
                                Text(scopedToSelection && model.selectedCountry != nil ? "Economic growth" : "Global real-GDP growth panorama")
                                    .font(.headline)
                                Chart(macroRows) { row in
                                    BarMark(x: .value("Country", row.country), y: .value("Annual GDP growth", row.gdp_growth ?? 0))
                                        .foregroundStyle((row.gdp_growth ?? 0) >= 0 ? ClaritasPalette.positiveText(for: colorScheme) : ClaritasPalette.negativeText(for: colorScheme))
                                }
                                .frame(height: 220)
                                Text("Latest World Development Indicator per country. Observation years can differ and are retained in the country drill-down.")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                        }

                        if !fredCommodityRows.isEmpty {
                            BrandCard {
                                VStack(alignment: .leading, spacing: 12) {
                                    Text("Global energy spot monitor")
                                        .font(.headline)
                                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 180), spacing: 10)], spacing: 10) {
                                        ForEach(fredCommodityRows) { quote in
                                            VStack(alignment: .leading, spacing: 5) {
                                                Text(quote.company_name ?? quote.symbol)
                                                    .font(.subheadline.weight(.semibold))
                                                Text(quote.price.map { String(format: "%.2f", $0) } ?? "—")
                                                    .font(.title3.weight(.semibold))
                                                    .monospacedDigit()
                                                Text("\(quote.unit ?? "unit unavailable") · \(quote.period_end ?? "period unavailable")")
                                                    .font(.caption2)
                                                    .foregroundStyle(.secondary)
                                                Text("Latest change \(mobileSignedPercent(quote.percent_change))")
                                                    .font(.caption)
                                                    .foregroundStyle((quote.percent_change ?? 0) >= 0
                                                        ? ClaritasPalette.positiveText(for: colorScheme)
                                                        : ClaritasPalette.negativeText(for: colorScheme))
                                            }
                                            .frame(maxWidth: .infinity, alignment: .leading)
                                            .padding(10)
                                            .background(ClaritasPalette.shellSurface(for: colorScheme), in: RoundedRectangle(cornerRadius: 12))
                                        }
                                    }
                                    Text("These EIA-origin spot series provide global energy context; their U.S. source jurisdiction is not treated as U.S. economic performance.")
                                        .font(.caption2)
                                        .foregroundStyle(.secondary)
                                    Text("This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.")
                                        .font(.caption2)
                                        .foregroundStyle(.secondary)
                                    Link("FRED API Terms of Use", destination: URL(string: "https://fred.stlouisfed.org/docs/api/terms_of_use.html")!)
                                        .font(.caption.weight(.semibold))
                                }
                            }
                        }

                        BrandCard {
                            VStack(alignment: .leading, spacing: 10) {
                                Text("Largest ECB currency moves")
                                    .font(.headline)
                                Chart(fxRows) { row in
                                    BarMark(x: .value("Currency", row.currency ?? row.country), y: .value("Daily change", row.fx_change_percent ?? 0))
                                        .foregroundStyle((row.fx_change_percent ?? 0) >= 0 ? ClaritasPalette.positiveText(for: colorScheme) : ClaritasPalette.negativeText(for: colorScheme))
                                }
                                .frame(height: 220)
                                Text("Daily local-currency performance against EUR; positive means the local currency strengthened.")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                        }

                        if !relationshipRows.isEmpty {
                            BrandCard {
                                VStack(alignment: .leading, spacing: 10) {
                                    Text("Equity direction vs currency direction")
                                        .font(.headline)
                                    Chart(relationshipRows) { row in
                                        PointMark(
                                            x: .value("Benchmark", row.index_change_percent ?? 0),
                                            y: .value("ECB FX daily", row.fx_change_percent ?? 0)
                                        )
                                        .foregroundStyle(ClaritasPalette.dataBlue(for: colorScheme))
                                        .annotation(position: .top) {
                                            Text(row.country).font(.caption2).foregroundStyle(.secondary)
                                        }
                                    }
                                    .frame(height: 220)
                                    Text("The frequencies differ, so quadrant placement is regime context—not correlation or causation.")
                                        .font(.caption2)
                                        .foregroundStyle(.secondary)
                                }
                            }
                        }
                    }

                    if let selected {
                        BrandCard {
                            VStack(alignment: .leading, spacing: 12) {
                                Text("\(selected.country_name) · \(selected.country)")
                                    .font(.headline)
                                LazyVGrid(columns: [GridItem(.adaptive(minimum: 130), spacing: 10)], spacing: 10) {
                                    BrandMetricCard(title: "Composite", value: mobileSignedPercent(selected.composite_change_percent), detail: "Mixed frequency", tone: nil)
                                    BrandMetricCard(title: selected.index_source ?? "Benchmark", value: mobileSignedPercent(selected.index_change_percent), detail: "\(selected.index_frequency ?? "frequency unavailable") · \(selected.index_period_end ?? "No period")", tone: nil)
                                    BrandMetricCard(title: "\(selected.currency ?? "FX") vs EUR", value: mobileSignedPercent(selected.fx_change_percent), detail: selected.fx_period_end ?? "No period", tone: nil)
                                    BrandMetricCard(title: "SEC filings", value: "\(selected.filing_count_7d)", detail: "Trailing 7 days", tone: nil)
                                    BrandMetricCard(title: "GDP growth", value: mobileSignedPercent(selected.gdp_growth), detail: "World Bank · \(selected.gdp_year.map { String($0) } ?? "year unavailable")", tone: ClaritasPalette.darkGreen)
                                    BrandMetricCard(title: "Inflation", value: selected.inflation.map { String(format: "%.1f%%", $0) } ?? "—", detail: "Annual consumer prices · \(selected.inflation_year.map { String($0) } ?? "—")", tone: nil)
                                    BrandMetricCard(title: "Unemployment", value: selected.unemployment.map { String(format: "%.1f%%", $0) } ?? "—", detail: "Share of labour force · \(selected.unemployment_year.map { String($0) } ?? "—")", tone: nil)
                                    BrandMetricCard(title: "Current account", value: mobileSignedPercent(selected.current_account), detail: "Share of GDP · \(selected.current_account_year.map { String($0) } ?? "—")", tone: nil)
                                }
                                Text("Composite = 75% latest national benchmark direction + 25% ECB daily FX direction when both exist; missing components are not imputed.")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                                DisclosureGroup("History & related instruments") {
                                    CountryMarketHistoryView(country: selected.country).id(selected.country)
                                }
                            }
                        }
                    }

                    BrandCard {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("Country regime ledger")
                                .font(.headline)
                            ForEach(rows) { row in
                                Button {
                                    model.selectedCountry = row.country.uppercased()
                                } label: {
                                    HStack(alignment: .top) {
                                        VStack(alignment: .leading, spacing: 3) {
                                            Text("\(row.country) · \(row.country_name)").font(.subheadline.weight(.semibold))
                                            Text("\(row.index_source ?? "Benchmark") \(mobileSignedPercent(row.index_change_percent)) · \(row.currency ?? "FX") \(mobileSignedPercent(row.fx_change_percent)) · GDP \(mobileSignedPercent(row.gdp_growth)) · SEC \(row.filing_count_7d)")
                                                .font(.caption).foregroundStyle(.secondary)
                                        }
                                        Spacer()
                                        Text(mobileSignedPercent(row.composite_change_percent))
                                            .font(.subheadline.weight(.semibold)).monospacedDigit()
                                            .foregroundStyle((row.composite_change_percent ?? 0) >= 0 ? ClaritasPalette.positiveText(for: colorScheme) : ClaritasPalette.negativeText(for: colorScheme))
                                    }
                                    .padding(10)
                                    .background(ClaritasPalette.shellSurface(for: colorScheme), in: RoundedRectangle(cornerRadius: 12))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 24)
            }
        }
        .task { await model.loadOptionalContext("markets") }
        .task(id: "\(scopedToSelection ? model.selectedCountry ?? "global" : "global")|\(model.overviewHours)") {
            #if DEBUG
            if ProcessInfo.processInfo.arguments.contains("-qa-map-snapshot") { return }
            #endif
            topicOverview = nil
            let scope = IntelligenceOverviewScope(hours: model.overviewHours, country: scopedToSelection ? model.selectedCountry : nil, topic: "markets", priority: "all")
            while !Task.isCancelled {
                guard let value = try? await model.api.fetchIntelligenceOverview(scope: scope), !Task.isCancelled else { return }
                topicOverview = value
                guard value.snapshot?.isWarming == true else { return }
                do { try await Task.sleep(nanoseconds: 15_000_000_000) } catch { return }
            }
        }
    }

    private func mobileSignedPercent(_ value: Double?) -> String {
        guard let value else { return "—" }
        return String(format: "%+.2f%%", value)
    }
}

private struct LegacyMarketsWorkspaceView: View {
    enum Direction: String, CaseIterable, Identifiable {
        case all
        case gainers
        case losers

        var id: String { rawValue }
        var title: String { rawValue.capitalized }
    }

    @EnvironmentObject private var model: AppModel
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @State private var query: String = ""
    @State private var exchangeFilter: String = "all"
    @State private var countryFilter: String = "all"
    @State private var marketFilter: String = "all"
    @State private var directionFilter: Direction = .all
    @State private var minMoveText: String = "0"

    private var exchangeOptions: [String] {
        Array(Set(model.marketQuotes.compactMap { $0.exchange?.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty })).sorted()
    }

    private var countryOptions: [String] {
        Array(Set(model.marketQuotes.filter { $0.scope != "global" && $0.instrument_type != "macro" }.compactMap { $0.country?.uppercased() }.filter { !$0.isEmpty })).sorted()
    }

    private var marketOptions: [MarketOption] {
        var mapped: [String: String] = [:]
        for quote in model.marketQuotes where quote.instrument_type != "macro" {
            let identity = marketIdentity(for: quote)
            guard let code = identity.code, !code.isEmpty else { continue }
            mapped[code] = identity.name ?? code
        }
        return mapped
            .map { MarketOption(code: $0.key, name: $0.value) }
            .sorted { $0.name < $1.name }
    }

    private var rows: [MarketQuote] {
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let minMove = Double(minMoveText) ?? 0
        var filtered = model.marketQuotes.filter { $0.instrument_type != "macro" }

        if let selectedCountry = model.selectedCountry?.uppercased(), !selectedCountry.isEmpty {
            filtered = filtered.filter { ($0.country ?? "").uppercased() == selectedCountry }
        }
        if exchangeFilter != "all" {
            filtered = filtered.filter { ($0.exchange ?? "").caseInsensitiveCompare(exchangeFilter) == .orderedSame }
        }
        if countryFilter != "all" {
            filtered = filtered.filter { ($0.country ?? "").uppercased() == countryFilter }
        }
        if marketFilter != "all" {
            filtered = filtered.filter { (marketIdentity(for: $0).code ?? "").uppercased() == marketFilter }
        }
        switch directionFilter {
        case .all:
            break
        case .gainers:
            filtered = filtered.filter { ($0.percent_change ?? 0) > 0 }
        case .losers:
            filtered = filtered.filter { ($0.percent_change ?? 0) < 0 }
        }
        if minMove > 0 {
            filtered = filtered.filter { abs($0.percent_change ?? 0) >= minMove }
        }
        if !term.isEmpty {
            filtered = filtered.filter { quote in
                [
                    quote.symbol,
                    quote.company_name ?? "",
                    quote.exchange ?? "",
                    quote.country ?? "",
                    quote.market_code ?? "",
                    quote.market_name ?? ""
                ]
                .joined(separator: " ")
                .lowercased()
                .contains(term)
            }
        }

        return filtered.sorted { abs($0.percent_change ?? 0) > abs($1.percent_change ?? 0) }
    }

    private var selectedQuote: MarketQuote? {
        guard let selectedSymbol = model.selectedSymbol?.uppercased(), !selectedSymbol.isEmpty else { return nil }
        return model.marketQuotes.first { $0.symbol.uppercased() == selectedSymbol }
    }

    private var relatedCountry: String? {
        if let selectedCountry = model.selectedCountry?.uppercased(), !selectedCountry.isEmpty {
            return selectedCountry
        }
        if let country = selectedQuote?.country?.uppercased(), !country.isEmpty {
            return country
        }
        return nil
    }

    private var relatedWeather: CountryWeather? {
        guard let relatedCountry else { return nil }
        return model.weather
            .filter { $0.country.uppercased() == relatedCountry }
            .sorted { $0.observed_at > $1.observed_at }
            .first
    }

    private var relatedNews: [NewsItem] {
        guard let relatedCountry else { return [] }
        return model.news
            .filter { $0.hasSubjectCountry(relatedCountry) }
            .sorted { NewsChronology.precedes($0, $1, order: .newestFirst) }
            .prefix(4)
            .map { $0 }
    }

    private var peerQuotes: [MarketQuote] {
        guard let relatedCountry else { return [] }
        return model.marketQuotes
            .filter { $0.instrument_type != "macro" && ($0.country ?? "").uppercased() == relatedCountry && $0.symbol != selectedQuote?.symbol }
            .sorted { abs($0.percent_change ?? 0) > abs($1.percent_change ?? 0) }
            .prefix(5)
            .map { $0 }
    }

    private var moversData: [LabeledValue] {
        rows.prefix(12).map {
            LabeledValue(
                label: $0.symbol,
                value: $0.percent_change ?? 0,
                detail: $0.company_name ?? "Market quote"
            )
        }
    }

    private var marketAverages: [LabeledValue] {
        var grouped: [String: (name: String, total: Double, count: Int)] = [:]
        for quote in rows {
            let identity = marketIdentity(for: quote)
            let code = identity.code ?? "UNMAPPED"
            let current = grouped[code] ?? (identity.name ?? code, 0, 0)
            grouped[code] = (current.name, current.total + (quote.percent_change ?? 0), current.count + 1)
        }
        return grouped.map { key, value in
            LabeledValue(
                label: key,
                value: value.count == 0 ? 0 : value.total / Double(value.count),
                detail: value.name
            )
        }
        .sorted { abs($0.value) > abs($1.value) }
        .prefix(8)
        .map { $0 }
    }

    private var countrySummaryRows: [CountryMarketSummary] {
        var grouped: [String: [MarketQuote]] = [:]
        for quote in rows {
            guard quote.scope != "global" else { continue }
            guard let country = quote.country?.uppercased(), !country.isEmpty else { continue }
            grouped[country, default: []].append(quote)
        }

        return grouped.map { country, quotes in
            let identity = marketIdentity(for: quotes[0])
            let avg = quotes.map { $0.percent_change ?? 0 }.reduce(0, +) / Double(max(quotes.count, 1))
            let top = quotes.max { abs($0.percent_change ?? 0) < abs($1.percent_change ?? 0) }
            return CountryMarketSummary(
                country: country,
                marketCode: identity.code ?? "UNMAPPED",
                marketName: identity.name ?? (identity.code ?? "Unmapped"),
                symbolCount: quotes.count,
                avgChange: avg,
                topSymbol: top?.symbol ?? "—",
                topMove: top?.percent_change ?? 0
            )
        }
        .sorted { $0.country < $1.country }
    }

    var body: some View {
        BrandBackground {
            ScrollView {
                VStack(spacing: 18) {
                    BrandCard {
                        VStack(alignment: .leading, spacing: 14) {
                            BrandSectionHeader(
                                kicker: "Markets",
                                title: "Market watch and correlations",
                                detail: "Watchlist quotes and country-level correlation views."
                            )

                            LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12)], spacing: 12) {
                                BrandMetricCard(title: "Quotes", value: "\(rows.count)", detail: "Quotes after current filters", tone: nil)
                                BrandMetricCard(
                                    title: "Countries",
                                    value: "\(Set(rows.compactMap { $0.country?.uppercased() }).count)",
                                    detail: "Represented in the current quote set",
                                    tone: ClaritasPalette.darkGreen
                                )
                                BrandMetricCard(
                                    title: "Focus",
                                    value: model.selectedSymbol?.uppercased() ?? relatedCountry ?? "Global",
                                    detail: model.selectedSymbol != nil ? "Selected symbol" : "Country correlation focus",
                                    tone: nil
                                )
                            }

                            HStack(spacing: 8) {
                                Button(model.isRefreshingMarketQuotes ? "Refreshing quotes…" : "Refresh quotes") {
                                    Task { await model.refreshMarketQuotes(forceRefresh: true) }
                                }
                                .buttonStyle(.borderedProminent)
                                .tint(ClaritasPalette.positiveText(for: colorScheme))
                                .disabled(model.isRefreshingMarketQuotes)

                                if model.selectedSymbol != nil {
                                    Button("Clear symbol") {
                                        model.selectedSymbol = nil
                                    }
                                    .buttonStyle(.bordered)
                                }
                            }
                        }
                    }

                    if horizontalSizeClass == .compact {
                        marketTriagePanel
                    }

                    BrandCard {
                        VStack(alignment: .leading, spacing: 12) {
                            Text("Filters")
                                .font(.headline)

                            HStack(spacing: 8) {
                                Image(systemName: "magnifyingglass")
                                    .foregroundStyle(.secondary)
                                TextField("Search symbol, company, exchange, or market", text: $query)
                                    .textInputAutocapitalization(.never)
                                    .autocorrectionDisabled()
                            }
                            .padding(10)
                            .background(ClaritasPalette.shellSurface(for: colorScheme), in: RoundedRectangle(cornerRadius: 12))
                            .overlay(
                                RoundedRectangle(cornerRadius: 12)
                                    .stroke(ClaritasPalette.shellBorder(for: colorScheme), lineWidth: 1)
                            )

                            HStack(spacing: 10) {
                                Picker("Exchange", selection: $exchangeFilter) {
                                    Text("All exchanges").tag("all")
                                    ForEach(exchangeOptions, id: \.self) { exchange in
                                        Text(exchange).tag(exchange)
                                    }
                                }
                                .pickerStyle(.menu)

                                Picker("Country", selection: $countryFilter) {
                                    Text("All countries").tag("all")
                                    ForEach(countryOptions, id: \.self) { country in
                                        Text(country).tag(country)
                                    }
                                }
                                .pickerStyle(.menu)
                            }

                            HStack(spacing: 10) {
                                Picker("Market", selection: $marketFilter) {
                                    Text("All markets").tag("all")
                                    ForEach(marketOptions) { market in
                                        Text("\(market.code) · \(market.name)").tag(market.code)
                                    }
                                }
                                .pickerStyle(.menu)

                                Picker("Direction", selection: $directionFilter) {
                                    ForEach(Direction.allCases) { direction in
                                        Text(direction.title).tag(direction)
                                    }
                                }
                                .pickerStyle(.segmented)
                            }

                            TextField("Min absolute % move", text: $minMoveText)
                                .keyboardType(.numbersAndPunctuation)
                                .textFieldStyle(.roundedBorder)
                        }
                    }

                    if horizontalSizeClass != .compact {
                        BrandCard {
                            VStack(alignment: .leading, spacing: 12) {
                            Text("Watchlist")
                                .font(.headline)
                            MarketQuoteListView(
                                quotes: rows,
                                selectedSymbol: model.selectedSymbol,
                                isRefreshing: model.isRefreshingMarketQuotes,
                                onRefresh: { Task { await model.refreshMarketQuotes(forceRefresh: true) } },
                                onSelectSymbol: { symbol in
                                    model.selectedSymbol = symbol
                                    if let quote = model.marketQuotes.first(where: { $0.symbol.uppercased() == symbol.uppercased() }),
                                       quote.scope == "country", let country = quote.country {
                                        model.selectedCountry = country.uppercased()
                                    }
                                }
                            )
                            }
                        }

                        BrandCard {
                            VStack(alignment: .leading, spacing: 12) {
                            Text("Symbol correlation")
                                .font(.headline)
                            if let selectedQuote {
                                let identity = marketIdentity(for: selectedQuote)
                                VStack(alignment: .leading, spacing: 10) {
                                    ProfileFactRow(label: "Primary market", value: "\(identity.name ?? "Unknown") (\(identity.code ?? "—"))")
                                    ProfileFactRow(label: "Country", value: selectedQuote.country?.uppercased() ?? "—")
                                    ProfileFactRow(label: "Source", value: "\(normalizedProviderName(selectedQuote.source_name) ?? "Unknown") · \(selectedQuote.frequency ?? "frequency unavailable")")
                                    ProfileFactRow(label: "Weather", value: relatedWeather.map { "\(compactNumber($0.temp_c))°C • \(compactNumber($0.humidity))% • \($0.weather_main ?? "—")" } ?? "No recent snapshot")

                                    if let history = selectedQuote.history, history.count > 1 {
                                        VStack(alignment: .leading, spacing: 6) {
                                            Text("Observation history")
                                                .font(.caption.weight(.semibold))
                                            Chart(history) { point in
                                                LineMark(
                                                    x: .value("Period", point.period_end),
                                                    y: .value(selectedQuote.unit ?? "Level", point.value)
                                                )
                                                .foregroundStyle(ClaritasPalette.dataBlue(for: colorScheme))
                                            }
                                            .frame(height: 150)
                                        }
                                    }

                                    if !relatedNews.isEmpty {
                                        VStack(alignment: .leading, spacing: 6) {
                                            Text("Related stories")
                                                .font(.caption.weight(.semibold))
                                            ForEach(relatedNews) { item in
                                                VStack(alignment: .leading, spacing: 2) {
                                                    Text(item.presentationTitle)
                                                        .font(.caption)
                                                        .foregroundStyle(.secondary)
                                                    if let disclosure = item.translationDisclosure {
                                                        Text(disclosure)
                                                            .font(.caption2.weight(.semibold))
                                                            .foregroundStyle(ClaritasPalette.dataBlue(for: colorScheme))
                                                    }
                                                }
                                            }
                                        }
                                    }

                                    if !peerQuotes.isEmpty {
                                        VStack(alignment: .leading, spacing: 6) {
                                            Text("Peer symbols")
                                                .font(.caption.weight(.semibold))
                                            ForEach(peerQuotes) { quote in
                                                Button(action: { model.selectedSymbol = quote.symbol }) {
                                                    HStack {
                                                        Text(quote.symbol)
                                                        Spacer()
                                                        Text(changeText(for: quote))
                                                            .foregroundStyle(changeColor(for: quote))
                                                    }
                                                    .font(.caption)
                                                }
                                                .buttonStyle(.plain)
                                            }
                                        }
                                    }
                                }
                            } else {
                                Text("Select a symbol to relate market movement with country weather and recent stories.")
                                    .font(.subheadline)
                                    .foregroundStyle(.secondary)
                            }
                            }
                        }
                    }

                    if !moversData.isEmpty || !marketAverages.isEmpty {
                        VStack(spacing: 12) {
                            BrandCard {
                                VStack(alignment: .leading, spacing: 10) {
                                    Text("Top movers")
                                        .font(.headline)
                                    Chart(moversData) { item in
                                        BarMark(
                                            x: .value("Symbol", item.label),
                                            y: .value("% change", item.value)
                                        )
                                        .foregroundStyle(item.value >= 0 ? ClaritasPalette.positiveText(for: colorScheme) : ClaritasPalette.negativeText(for: colorScheme))
                                    }
                                    .frame(height: 180)
                                }
                            }

                            BrandCard {
                                VStack(alignment: .leading, spacing: 10) {
                                    Text("Index regime")
                                        .font(.headline)
                                    Chart(marketAverages) { item in
                                        BarMark(
                                            x: .value("Market", item.label),
                                            y: .value("Average change", item.value)
                                        )
                                        .foregroundStyle(item.value >= 0 ? ClaritasPalette.dataBlue(for: colorScheme) : ClaritasPalette.negativeText(for: colorScheme))
                                    }
                                    .frame(height: 180)
                                }
                            }
                        }
                    }

                    BrandCard {
                        VStack(alignment: .leading, spacing: 12) {
                            Text("Country market map")
                                .font(.headline)
                            if countrySummaryRows.isEmpty {
                                Text("No country-level market groups match the current filters.")
                                    .font(.subheadline)
                                    .foregroundStyle(.secondary)
                            } else {
                                ForEach(countrySummaryRows) { row in
                                    HStack(alignment: .top) {
                                        VStack(alignment: .leading, spacing: 4) {
                                            Text("\(row.country) • \(row.marketCode)")
                                                .font(.subheadline.weight(.semibold))
                                            Text(row.marketName)
                                                .font(.caption)
                                                .foregroundStyle(.secondary)
                                        }
                                        Spacer()
                                        VStack(alignment: .trailing, spacing: 4) {
                                            Text("\(row.symbolCount) symbols")
                                                .font(.caption)
                                                .foregroundStyle(.secondary)
                                            Text("\(row.avgChange >= 0 ? "+" : "")\(row.avgChange.formatted(.number.precision(.fractionLength(2))))%")
                                                .font(.caption.weight(.semibold))
                                                .foregroundStyle(row.avgChange >= 0 ? ClaritasPalette.positiveText(for: colorScheme) : ClaritasPalette.negativeText(for: colorScheme))
                                            Text("Top: \(row.topSymbol) • \(row.topMove >= 0 ? "+" : "")\(row.topMove.formatted(.number.precision(.fractionLength(2))))%")
                                                .font(.caption2)
                                                .foregroundStyle(.secondary)
                                        }
                                    }
                                    .padding(10)
                                    .background(ClaritasPalette.shellSurface(for: colorScheme), in: RoundedRectangle(cornerRadius: 12))
                                    .overlay(
                                        RoundedRectangle(cornerRadius: 12)
                                            .stroke(ClaritasPalette.shellBorder(for: colorScheme), lineWidth: 1)
                                    )
                                }
                            }
                        }
                    }
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 24)
            }
        }
    }

    private var marketTriagePanel: some View {
        BrandCard {
            VStack(alignment: .leading, spacing: 12) {
                Text(model.selectedSymbol == nil ? "Watchlist" : "Selected symbol")
                    .font(.headline)

                if let selectedQuote {
                    HStack(alignment: .firstTextBaseline) {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(selectedQuote.symbol)
                                .font(.title2.weight(.semibold))
                            Text(selectedQuote.company_name ?? selectedQuote.exchange ?? "Market")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        Spacer()
                        VStack(alignment: .trailing, spacing: 3) {
                            Text(selectedQuote.price.map { String(format: "%.2f", $0) } ?? "—")
                                .font(.title3.weight(.semibold))
                                .monospacedDigit()
                            Text(changeText(for: selectedQuote))
                                .font(.subheadline.weight(.semibold))
                                .monospacedDigit()
                                .foregroundStyle(changeColor(for: selectedQuote))
                        }
                    }

                    ProfileFactRow(
                        label: "Context",
                        value: "\(selectedQuote.country?.uppercased() ?? "—") · \(relatedWeather.map { "\(compactNumber($0.temp_c))°C \($0.weather_main ?? "")" } ?? "No weather")"
                    )

                    if let headline = relatedNews.first {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(headline.presentationTitle)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                                .lineLimit(2)
                            if let disclosure = headline.translationDisclosure {
                                Text(disclosure)
                                    .font(.caption2.weight(.semibold))
                                    .foregroundStyle(ClaritasPalette.dataBlue(for: colorScheme))
                            }
                        }
                    }

                    Divider()
                }

                MarketQuoteListView(
                    quotes: Array(rows.prefix(8)),
                    selectedSymbol: model.selectedSymbol,
                    isRefreshing: model.isRefreshingMarketQuotes,
                    onRefresh: { Task { await model.refreshMarketQuotes(forceRefresh: true) } },
                    onSelectSymbol: { symbol in
                        model.selectedSymbol = symbol
                        if let quote = model.marketQuotes.first(where: {
                            $0.symbol.uppercased() == symbol.uppercased()
                        }), quote.scope == "country", let country = quote.country {
                            model.selectedCountry = country.uppercased()
                        }
                    }
                )
            }
        }
    }

    private func changeText(for quote: MarketQuote) -> String {
        let value = quote.percent_change ?? quote.change ?? 0
        return "\(value >= 0 ? "+" : "")\(value.formatted(.number.precision(.fractionLength(2))))%"
    }

    private func changeColor(for quote: MarketQuote) -> Color {
        (quote.percent_change ?? quote.change ?? 0) >= 0
            ? ClaritasPalette.positiveText(for: colorScheme)
            : ClaritasPalette.negativeText(for: colorScheme)
    }
}

struct PoliciesWorkspaceView: View {
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        BrandBackground {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    BrandSectionHeader(
                        kicker: "Reference",
                        title: "Policies and usage guidelines",
                        detail: "Privacy, terms, data handling, and product governance in a reading-first format."
                    )
                    .padding(.bottom, 20)

                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(legalPolicies) { policy in
                                NavigationLink {
                                    PolicyDetailView(policy: policy)
                                } label: {
                                    Text(policy.title)
                                        .font(.caption.weight(.semibold))
                                        .padding(.horizontal, 12)
                                        .frame(minHeight: ClaritasLayout.minimumTouchTarget)
                                        .background(
                                            ClaritasPalette.shellSurface(for: colorScheme),
                                            in: Capsule()
                                        )
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                    .padding(.bottom, 20)

                    ForEach(Array(legalPolicies.enumerated()), id: \.element.id) { index, policy in
                        VStack(alignment: .leading, spacing: 14) {
                            Text(String(format: "%02d", index + 1))
                                .font(.caption2.weight(.bold))
                                .foregroundStyle(ClaritasPalette.shellAccentSecondary(for: colorScheme))
                            Text(policy.title)
                                .font(.title2.weight(.semibold))
                            Text(policy.intro)
                                .font(.body)
                                .foregroundStyle(ClaritasPalette.shellInk(for: colorScheme))

                            ForEach(policy.items, id: \.self) { item in
                                HStack(alignment: .top, spacing: 10) {
                                    Circle()
                                        .fill(ClaritasPalette.shellAccentSecondary(for: colorScheme))
                                        .frame(width: 6, height: 6)
                                        .padding(.top, 7)
                                    Text(item)
                                        .font(.subheadline)
                                        .foregroundStyle(.secondary)
                                        .fixedSize(horizontal: false, vertical: true)
                                }
                            }

                            Text(policy.note)
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                                .padding(12)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(
                                    ClaritasPalette.shellAccent(for: colorScheme).opacity(0.08),
                                    in: RoundedRectangle(cornerRadius: ClaritasLayout.controlRadius)
                                )
                        }
                        .padding(.vertical, 24)
                        .overlay(alignment: .top) {
                            Divider()
                        }
                    }

                    DisclosureGroup("Claritas colour reference") {
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 140), spacing: 10)], spacing: 10) {
                            BrandSwatch(
                                name: "Midnight Navy",
                                hex: "#102033",
                                color: ClaritasPalette.darkBlue
                            )
                            BrandSwatch(
                                name: "Evidence Blue",
                                hex: colorScheme == .dark ? "#BACBDA" : "#52718F",
                                color: ClaritasPalette.dataBlue(for: colorScheme)
                            )
                            BrandSwatch(
                                name: "Warm Beige",
                                hex: "#D8DDE2",
                                color: ClaritasPalette.beige
                            )
                            BrandSwatch(
                                name: "Working Surface",
                                hex: colorScheme == .dark ? "#14263A" : "#FFFCF5",
                                color: ClaritasPalette.shellSurface(for: colorScheme)
                            )
                            BrandSwatch(
                                name: "Muted Text",
                                hex: colorScheme == .dark ? "#B7C7D6" : "#526578",
                                color: ClaritasPalette.shellMuted(for: colorScheme)
                            )
                            BrandSwatch(
                                name: "Primary Ink",
                                hex: colorScheme == .dark ? "#F8F5EE" : "#172B40",
                                color: ClaritasPalette.shellInk(for: colorScheme)
                            )
                        }
                        .padding(.top, 14)
                    }
                    .font(.headline)
                    .padding(.vertical, 20)
                }
                .frame(maxWidth: 760, alignment: .leading)
                .padding(.horizontal, 24)
                .padding(.vertical, 24)
                .frame(maxWidth: .infinity)
            }
        }
    }
}

private struct BrandSwatch: View {
    let name: String
    let hex: String
    let color: Color

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            RoundedRectangle(cornerRadius: 14)
                .fill(color)
                .frame(height: 68)
                .overlay(
                    RoundedRectangle(cornerRadius: 14)
                        .stroke(Color.black.opacity(0.06), lineWidth: 1)
                )
            Text(name)
                .font(.subheadline.weight(.semibold))
            Text(hex)
                .font(.caption)
                .foregroundStyle(.secondary)
        }
    }
}

private struct ProfileFactRow: View {
    let label: String
    let value: String

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(label)
                .font(.caption)
                .foregroundStyle(.secondary)
            Spacer()
            Text(value)
                .font(.subheadline.weight(.semibold))
                .multilineTextAlignment(.trailing)
        }
    }
}

private func shortDateTimeLabel(_ value: String?) -> String {
    guard let value, let date = APIDateParser.parse(value) else { return "" }
    return date.formatted(date: .abbreviated, time: .shortened)
}

private func shortDateTimeLabel(_ value: Date?) -> String {
    value?.formatted(date: .abbreviated, time: .shortened) ?? ""
}

private func dateOnlyLabel(_ date: Date) -> String {
    return date.formatted(.dateTime.year().month(.abbreviated).day())
}

private func compactNumber(_ value: Double?) -> String {
    guard let value else { return "—" }
    let formatter = NumberFormatter()
    formatter.numberStyle = .decimal
    formatter.maximumFractionDigits = abs(value) >= 100 ? 0 : 1
    return formatter.string(from: NSNumber(value: value)) ?? String(format: "%.1f", value)
}

private func trimmed(_ value: String?) -> String? {
    guard let value else { return nil }
    let next = value.trimmingCharacters(in: .whitespacesAndNewlines)
    return next.isEmpty ? nil : next
}

private func normalizedProviderName(_ value: String?) -> String? {
    guard let value = trimmed(value) else { return nil }
    switch value.lowercased() {
    case "gdelt":
        return "GDELT"
    case "institutional_rss":
        return "Institutional RSS"
    case "openweather":
        return "OpenWeather"
    case "nws":
        return "NOAA/NWS"
    case "sec_edgar":
        return "SEC EDGAR"
    case "ecb":
        return "ECB"
    case "oecd":
        return "OECD"
    case "fred":
        return "FRED"
    case "world_bank_wdi":
        return "World Bank WDI"
    default:
        return value
    }
}

private func newsImageURLString(_ item: NewsItem) -> String? {
    guard let payload = item.payload?.object else { return nil }
    if let image = trimmed(payload["image"]?.string) { return image }
    if let image = trimmed(payload["urlToImage"]?.string) { return image }
    if let image = trimmed(payload["image_url"]?.string) { return image }
    if let raw = payload["raw"]?.object {
        if let image = trimmed(raw["image"]?.string) { return image }
        if let image = trimmed(raw["urlToImage"]?.string) { return image }
        if let image = trimmed(raw["image_url"]?.string) { return image }
    }
    return nil
}

private func newsHasImage(_ item: NewsItem) -> Bool {
    newsImageURLString(item) != nil
}

private func newsSourceLabel(_ item: NewsItem) -> String? {
    if item.source_name?.lowercased() == "gdelt",
       let publisher = trimmed(item.publisher)
            ?? trimmed(item.payload?.object?["source"]?.string) {
        return "\(publisher) · via GDELT"
    }
    if let publisher = trimmed(item.publisher) {
        return publisher
    }
    if let source = normalizedProviderName(item.source_name) {
        return source
    }
    guard let payload = item.payload?.object else { return nil }
    if let source = normalizedProviderName(payload["provider"]?.string) {
        return source
    }
    if let source = normalizedProviderName(payload["source"]?.string) {
        return source
    }
    if let raw = payload["raw"]?.object {
        if let source = normalizedProviderName(raw["source"]?.string) {
            return source
        }
        if let source = normalizedProviderName(raw["publisher"]?.string) {
            return source
        }
    }
    return nil
}

private func marketIdentity(for quote: MarketQuote) -> (code: String?, name: String?, kind: String?) {
    let payload = quote.payload?.object
    let market = payload?["market"]?.object
    let profile = payload?["profile"]?.object
    return (
        trimmed(quote.market_code)
            ?? trimmed(market?["code"]?.string)
            ?? trimmed(profile?["market_code"]?.string),
        trimmed(quote.market_name)
            ?? trimmed(market?["name"]?.string)
            ?? trimmed(profile?["market_name"]?.string),
        trimmed(quote.market_kind)
            ?? trimmed(market?["kind"]?.string)
    )
}

private struct CountryMarketListView: View {
    let rows: [CountryMarketOverview]
    let selectedCountry: String?
    let isRefreshing: Bool
    let onRefresh: () -> Void
    let onSelectCountry: (String) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Country market regimes").font(.headline)
                Spacer()
                Button(isRefreshing ? "Refreshing…" : "Refresh", action: onRefresh)
                    .buttonStyle(.bordered)
                    .disabled(isRefreshing)
            }
            if rows.isEmpty {
                Text("No benchmark, ECB or SEC country regimes are loaded.")
                    .font(.subheadline).foregroundStyle(.secondary)
            }
            ForEach(rows.sorted { abs($0.composite_change_percent ?? 0) > abs($1.composite_change_percent ?? 0) }.prefix(20)) { row in
                Button { onSelectCountry(row.country) } label: {
                    HStack(alignment: .top) {
                        VStack(alignment: .leading, spacing: 3) {
                            Text("\(row.country) · \(row.country_name)").font(.subheadline.weight(.semibold))
                            Text("\(row.index_source ?? "Benchmark") \(percent(row.index_change_percent)) · \(row.currency ?? "FX") \(percent(row.fx_change_percent)) · SEC \(row.filing_count_7d)")
                                .font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Text(percent(row.composite_change_percent)).font(.subheadline.weight(.semibold)).monospacedDigit()
                    }
                    .padding(10)
                    .background((selectedCountry?.uppercased() == row.country.uppercased() ? Color.accentColor.opacity(0.12) : Color.secondary.opacity(0.06)), in: RoundedRectangle(cornerRadius: 12))
                }
                .buttonStyle(.plain)
            }
        }
    }

    private func percent(_ value: Double?) -> String {
        guard let value else { return "—" }
        return String(format: "%+.2f%%", value)
    }
}

private struct MarketQuoteListView: View {
    let quotes: [MarketQuote]
    let selectedSymbol: String?
    let isRefreshing: Bool
    let onRefresh: () -> Void
    let onSelectSymbol: (String) -> Void
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        VStack(spacing: 10) {
            HStack {
                Text("Licensed market snapshots (when configured)")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                Spacer()
                Button(action: onRefresh) {
                    Text(isRefreshing ? "Refreshing…" : "Refresh")
                }
                .buttonStyle(.bordered)
                .disabled(isRefreshing)
            }

            if quotes.isEmpty {
                Text("No market rows.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                ForEach(quotes) { quote in
                    let metadata = marketQuoteMetadata(quote)
                    Button(action: { onSelectSymbol(quote.symbol) }) {
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Text(quote.symbol)
                                    .font(.subheadline.weight(.semibold))
                                if let exchange = quote.exchange, !exchange.isEmpty {
                                    Text(exchange)
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                                Spacer()
                                Text(priceLabel(quote))
                                    .font(.subheadline.weight(.semibold))
                            }
                            Text(quote.company_name ?? "—")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                            HStack(spacing: 8) {
                                if let marketCode = metadata.marketCode, !marketCode.isEmpty {
                                    Text(marketCode)
                                        .font(.caption2.weight(.semibold))
                                        .padding(.horizontal, 7)
                                        .padding(.vertical, 3)
                                        .background(ClaritasPalette.darkBlue.opacity(0.12), in: Capsule())
                                        .foregroundStyle(ClaritasPalette.dataBlue(for: colorScheme))
                                }
                                if let industry = metadata.industry, !industry.isEmpty {
                                    Text(industry)
                                        .font(.caption2)
                                        .lineLimit(1)
                                        .foregroundStyle(.secondary)
                                }
                            }
                            HStack(spacing: 12) {
                                Text(changeLabel(quote))
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(changeColor(quote))
                                Text("Open \(valueOrDash(quote.open_price))")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                                Text("High \(valueOrDash(quote.high_price))")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                                Text("Low \(valueOrDash(quote.low_price))")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                            if let marketCap = metadata.marketCap {
                                Text("Market cap \(formatCompactNumber(marketCap))")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                            Text(
                                "Observed " +
                                (quote.observedDate?.formatted(date: .abbreviated, time: .shortened) ?? quote.observed_at)
                            )
                                .font(.caption2)
                                .foregroundStyle(.secondary)

                            if let profileURL = metadata.webURL ?? quoteURL(quote) {
                                Link(destination: profileURL) {
                                    Text("Open source")
                                        .font(.caption2.weight(.semibold))
                                        .padding(.horizontal, 8)
                                        .padding(.vertical, 5)
                                        .background(ClaritasPalette.shellSurface(for: colorScheme), in: Capsule())
                                        .overlay(
                                            Capsule().stroke(ClaritasPalette.shellBorder(for: colorScheme), lineWidth: 1)
                                        )
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(10)
                        .background(
                            ((selectedSymbol ?? "").uppercased() == quote.symbol.uppercased()
                                ? ClaritasPalette.darkGreen.opacity(0.12)
                                : ClaritasPalette.shellSurface(for: colorScheme)),
                            in: RoundedRectangle(cornerRadius: 10)
                        )
                        .overlay(
                            RoundedRectangle(cornerRadius: 10)
                                .stroke(ClaritasPalette.shellBorder(for: colorScheme), lineWidth: 1)
                        )
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private func priceLabel(_ quote: MarketQuote) -> String {
        let price = valueOrDash(quote.price)
        if let currency = quote.currency, !currency.isEmpty {
            return "\(price) \(currency)"
        }
        return price
    }

    private func changeLabel(_ quote: MarketQuote) -> String {
        guard let change = quote.change else { return "—" }
        let pct = quote.percent_change.map { String(format: "%.2f%%", $0) } ?? "—"
        return String(format: "%+.2f", change) + " · " + pct
    }

    private func changeColor(_ quote: MarketQuote) -> Color {
        guard let change = quote.change else { return ClaritasPalette.grey }
        if change > 0 { return ClaritasPalette.positiveText(for: colorScheme) }
        if change < 0 { return ClaritasPalette.negativeText(for: colorScheme) }
        return ClaritasPalette.grey
    }

    private func valueOrDash(_ value: Double?) -> String {
        guard let value else { return "—" }
        return String(format: "%.2f", value)
    }

    private func formatCompactNumber(_ value: Double) -> String {
        let formatter = NumberFormatter()
        formatter.numberStyle = .decimal
        formatter.maximumFractionDigits = value >= 1_000_000_000 ? 1 : 0
        let suffix: String
        let scaled: Double
        if value >= 1_000_000_000_000 {
            scaled = value / 1_000_000_000_000
            suffix = "T"
        } else if value >= 1_000_000_000 {
            scaled = value / 1_000_000_000
            suffix = "B"
        } else if value >= 1_000_000 {
            scaled = value / 1_000_000
            suffix = "M"
        } else if value >= 1_000 {
            scaled = value / 1_000
            suffix = "K"
        } else {
            scaled = value
            suffix = ""
        }
        let number = formatter.string(from: NSNumber(value: scaled)) ?? String(format: "%.1f", scaled)
        return number + suffix
    }

    private func quoteURL(_ quote: MarketQuote) -> URL? {
        guard let sourceURL = quote.source_url?.trimmingCharacters(in: .whitespacesAndNewlines),
              !sourceURL.isEmpty else { return nil }
        return URL(string: sourceURL)
    }
}

private struct MarketQuoteMetadata {
    let marketCode: String?
    let marketName: String?
    let industry: String?
    let marketCap: Double?
    let ipo: String?
    let webURL: URL?
}

private func marketQuoteMetadata(_ quote: MarketQuote) -> MarketQuoteMetadata {
    guard let payload = quote.payload?.object else {
        return MarketQuoteMetadata(
            marketCode: quote.market_code,
            marketName: quote.market_name,
            industry: nil,
            marketCap: nil,
            ipo: nil,
            webURL: nil
        )
    }
    let profile = payload["profile"]?.object ?? [:]
    let webURL: URL?
    if let web = profile["web_url"]?.string?.trimmingCharacters(in: .whitespacesAndNewlines), !web.isEmpty {
        webURL = URL(string: web)
    } else {
        webURL = nil
    }

    return MarketQuoteMetadata(
        marketCode: trimmed(quote.market_code) ?? profile["market_code"]?.string,
        marketName: trimmed(quote.market_name) ?? profile["market_name"]?.string,
        industry: profile["industry"]?.string,
        marketCap: profile["market_cap"]?.number,
        ipo: profile["ipo"]?.string,
        webURL: webURL
    )
}

private struct DashboardHeaderView: View {
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        HStack(alignment: .center, spacing: 16) {
            ZStack {
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .fill(ClaritasPalette.darkBlue)
                    .frame(width: 58, height: 58)
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .stroke(Color.white.opacity(0.24), lineWidth: 1)
                    .frame(width: 58, height: 58)
                Text("C")
                    .font(.system(size: 24, weight: .semibold, design: .serif))
                    .foregroundStyle(ClaritasPalette.offWhite)
                Circle()
                    .fill(ClaritasPalette.orange)
                    .frame(width: 9, height: 9)
                    .offset(x: 20, y: -20)
            }
            VStack(alignment: .leading, spacing: 6) {
                Text("Signal desk overview")
                    .font(.headline)
                    .foregroundStyle(ClaritasPalette.shellInk(for: colorScheme))
                Text("Global intelligence with trusted identity.")
                    .font(.subheadline)
                    .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
            }
            Spacer()
            HStack(spacing: 10) {
                Image(systemName: "gearshape")
                Image(systemName: "line.3.horizontal")
                Image(systemName: "person.crop.circle")
            }
            .foregroundStyle(ClaritasPalette.shellSidebar(for: colorScheme))
            .font(.title3)
        }
        .padding(16)
        .brandGlass(cornerRadius: 18, elevated: true)
    }
}

private struct DashboardBackground<Content: View>: View {
    @ViewBuilder var content: Content
    @Environment(\.colorScheme) private var colorScheme

    init(@ViewBuilder content: () -> Content) {
        self.content = content()
    }

    var body: some View {
        ZStack {
            LinearGradient(
                colors: [
                    ClaritasPalette.shellBackgroundElevated(for: colorScheme),
                    ClaritasPalette.shellBackground(for: colorScheme),
                    colorScheme == .dark
                        ? Color(hex: "#191817")
                        : Color(hex: "#EFE1CF")
                ],
                startPoint: .top,
                endPoint: .bottom
            )
            .ignoresSafeArea()

            LinearGradient(
                colors: [
                    ClaritasPalette.shellAccentSecondary(for: colorScheme).opacity(colorScheme == .dark ? 0.08 : 0.07),
                    Color.clear,
                    ClaritasPalette.shellAccent(for: colorScheme).opacity(colorScheme == .dark ? 0.1 : 0.05)
                ],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            .ignoresSafeArea()

            content
        }
    }
}

private struct DashboardCard<Content: View>: View {
    @ViewBuilder var content: Content

    init(@ViewBuilder content: () -> Content) {
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            content
        }
        .padding(16)
        .brandGlass(cornerRadius: 18, elevated: true)
    }
}

private struct FooterLinksView: View {
    var body: some View {
        DashboardCard {
            VStack(alignment: .leading, spacing: 12) {
                Text("Claritas")
                    .font(.caption2.weight(.semibold))
                    .tracking(3)
                    .foregroundStyle(.secondary)

                LazyVGrid(
                    columns: [GridItem(.adaptive(minimum: 140), alignment: .leading)],
                    alignment: .leading,
                    spacing: 10
                ) {
                    ForEach(legalPolicies) { policy in
                        NavigationLink {
                            PolicyDetailView(policy: policy)
                        } label: {
                            Text(policy.title)
                                .font(.footnote)
                                .foregroundStyle(.primary)
                        }
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

struct LegalPolicy: Identifiable {
    let id: String
    let title: String
    let intro: String
    let items: [String]
    let note: String
}

let legalPolicies: [LegalPolicy] = [
    LegalPolicy(
        id: "cookie-policy",
        title: "Cookie Policy",
        intro: "We use cookies and similar technologies to keep Claritas secure, remember preferences, and understand usage.",
        items: [
            "Strictly necessary cookies keep sessions active and prevent unauthorized access.",
            "Preference cookies remember language, layout, and theme choices.",
            "Analytics cookies help measure performance and improve dashboards.",
            "Marketing cookies are only used when enabled to surface relevant updates."
        ],
        note: "You can manage cookie settings in your browser and clear stored data at any time."
    ),
    LegalPolicy(
        id: "privacy-statement",
        title: "Privacy Statement",
        intro: "Claritas collects only the data needed to provide secure access and operational insights.",
        items: [
            "Authentication data verifies identity and enforces access controls.",
            "Operational metrics keep the platform reliable and monitor anomalies.",
            "We do not sell personal data; sharing is limited to trusted providers.",
            "Retention follows security, compliance, and support requirements."
        ],
        note: "You can request access, correction, or deletion of your data through your administrator."
    ),
    LegalPolicy(
        id: "terms-of-use",
        title: "Terms of Use",
        intro: "By using Claritas you agree to use the platform responsibly for authorized purposes.",
        items: [
            "Do not bypass security controls or access data without permission.",
            "Respect rate limits and avoid actions that degrade service.",
            "Claritas content and reports remain the property of Claritas and its licensors.",
            "By using FRED-powered market data in Claritas, you also agree to the FRED API Terms of Use linked beside those observations.",
            "We may update these terms to reflect product or regulatory changes."
        ],
        note: "Violations may result in suspended access or termination of accounts."
    ),
    LegalPolicy(
        id: "copyright",
        title: "Copyright",
        intro: "Claritas content, visualizations, and branding are protected by intellectual property laws.",
        items: [
            "Use Claritas outputs for internal analysis within your organization.",
            "Do not reproduce or distribute Claritas materials without permission.",
            "Third-party sources remain subject to their own licensing terms.",
            "Trademarks and logos must not be altered or used misleadingly."
        ],
        note: "Contact your Claritas representative for licensing questions or permissions."
    )
]

struct PolicyDetailView: View {
    let policy: LegalPolicy
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text(policy.title)
                    .font(.title2.weight(.semibold))
                Text(policy.intro)
                    .foregroundStyle(.secondary)

                VStack(alignment: .leading, spacing: 10) {
                    ForEach(policy.items, id: \.self) { item in
                        HStack(alignment: .top, spacing: 10) {
                            Circle()
                                .fill(Color.secondary.opacity(0.6))
                                .frame(width: 6, height: 6)
                                .padding(.top, 6)
                            Text(item)
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                    }
                }

                Text(policy.note)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            .padding(20)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .navigationTitle(policy.title)
        .background(ClaritasPalette.shellBackground(for: colorScheme))
    }
}

enum SignalMapMode: String, CaseIterable, Identifiable {
    case signals
    case news
    case weather
    case leadership
    case transport

    var id: String { rawValue }

    var label: String {
        switch self {
        case .signals: return "Signals"
        case .news: return "News"
        case .weather: return "Weather"
        case .leadership: return "Leaders"
        case .transport: return "Transport"
        }
    }

    var title: String {
        switch self {
        case .signals: return "Cross-source signal relevance"
        case .news: return "Story concentration"
        case .weather: return "Latest weather conditions"
        case .leadership: return "Country leadership"
        case .transport: return "Live scoped movement"
        }
    }

    var legend: String {
        switch self {
        case .signals: return "Signal relevance"
        case .news: return "Mapped stories"
        case .weather: return "Temperature severity"
        case .leadership: return "Leadership records"
        case .transport: return "Tracked movement"
        }
    }
}

enum SignalMapRegion: String, CaseIterable, Identifiable {
    case global
    case americas
    case europe
    case africa
    case asia
    case apac
    case oceania

    var id: String { rawValue }
    var label: String { rawValue.capitalized }

    var geographicBounds: (minLon: Double, maxLon: Double, minLat: Double, maxLat: Double) {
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

    var coordinateRegion: MKCoordinateRegion {
        switch self {
        case .global:
            return MKCoordinateRegion(
                center: CLLocationCoordinate2D(latitude: 15, longitude: 0),
                span: MKCoordinateSpan(latitudeDelta: 145, longitudeDelta: 358)
            )
        case .americas:
            return MKCoordinateRegion(
                center: CLLocationCoordinate2D(latitude: 13, longitude: -82),
                span: MKCoordinateSpan(latitudeDelta: 132, longitudeDelta: 112)
            )
        case .europe:
            return MKCoordinateRegion(
                center: CLLocationCoordinate2D(latitude: 52, longitude: 15),
                span: MKCoordinateSpan(latitudeDelta: 42, longitudeDelta: 64)
            )
        case .africa:
            return MKCoordinateRegion(
                center: CLLocationCoordinate2D(latitude: 2, longitude: 20),
                span: MKCoordinateSpan(latitudeDelta: 76, longitudeDelta: 84)
            )
        case .asia:
            return MKCoordinateRegion(
                center: CLLocationCoordinate2D(latitude: 34, longitude: 88),
                span: MKCoordinateSpan(latitudeDelta: 92, longitudeDelta: 132)
            )
        case .apac:
            return MKCoordinateRegion(
                center: CLLocationCoordinate2D(latitude: 10, longitude: 120),
                span: MKCoordinateSpan(latitudeDelta: 105, longitudeDelta: 132)
            )
        case .oceania:
            return MKCoordinateRegion(
                center: CLLocationCoordinate2D(latitude: -24, longitude: 145),
                span: MKCoordinateSpan(latitudeDelta: 65, longitudeDelta: 82)
            )
        }
    }

    func contains(_ iso: String) -> Bool {
        let normalized = iso.uppercased()
        switch self {
        case .global:
            return true
        case .americas:
            return Self.americasCountries.contains(normalized)
        case .europe:
            return Self.europeCountries.contains(normalized)
        case .africa:
            return Self.africaCountries.contains(normalized)
        case .asia:
            return Self.asiaCountries.contains(normalized)
        case .apac:
            return Self.apacCountries.contains(normalized)
        case .oceania:
            return Self.oceaniaCountries.contains(normalized)
        }
    }

    private static let americasCountries: Set<String> = [
        "AR", "BO", "BR", "CA", "CL", "CO", "CR", "CU", "DO", "EC", "GT", "HN",
        "JM", "MX", "NI", "PA", "PE", "PR", "PY", "SV", "TT", "US", "UY", "VE"
    ]
    private static let europeCountries: Set<String> = [
        "AL", "AT", "BA", "BE", "BG", "CH", "CZ", "DE", "DK", "EE", "ES", "FI",
        "FR", "GB", "GR", "HR", "HU", "IE", "IS", "IT", "LT", "LU", "LV", "NL",
        "NO", "PL", "PT", "RO", "RS", "SE", "SI", "SK", "UA"
    ]
    private static let africaCountries: Set<String> = [
        "AO", "BF", "BI", "BJ", "BW", "CD", "CG", "CI", "CM", "DZ", "EG", "ET",
        "GA", "GH", "KE", "LY", "MA", "MG", "ML", "MZ", "NA", "NE", "NG", "RW",
        "SD", "SN", "SO", "TZ", "UG", "ZA", "ZM", "ZW"
    ]
    private static let asiaCountries: Set<String> = [
        "AE", "AF", "BD", "BH", "CN", "HK", "ID", "IL", "IN", "IQ", "IR", "JO",
        "JP", "KH", "KP", "KR", "KW", "KZ", "LA", "LB", "LK", "MM", "MN", "MY",
        "NP", "OM", "PH", "PK", "QA", "RU", "SA", "SG", "SY", "TH", "TR", "TW",
        "UZ", "VN", "YE"
    ]
    private static let apacCountries: Set<String> = [
        "AU", "BD", "BN", "CN", "FJ", "HK", "ID", "IN", "JP", "KH", "KR", "LA",
        "LK", "MM", "MN", "MY", "NP", "NZ", "PG", "PH", "PK", "SG", "TH", "TW", "VN"
    ]
    private static let oceaniaCountries: Set<String> = [
        "AU", "FJ", "FM", "KI", "MH", "NR", "NZ", "PG", "PW", "SB", "TO", "TV", "VU", "WS"
    ]
}

struct SignalMapPanel: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @AppStorage("DEFAULT_MAP_MODE") private var storedMode: String = SignalMapMode.signals.rawValue
    @State private var mode: SignalMapMode = .signals
    @State private var region: SignalMapRegion = .global
    @State private var compareMode = false
    @State private var comparisonCountry: String?
    @State private var pinnedCountry: String?
    @State private var resetToken = 0
    private var events: [IntelligenceEvent] {
        guard let overview = model.intelligenceOverview else { return [] }
        return overviewOnly ? overview.mappedEvents : overview.events
    }
    private var eventLoadError: String? { model.intelligenceOverviewError }
    private var eventLoading: Bool { model.isRefreshingIntelligenceOverview }
    @State private var profileCountry: String?
    @State private var showsCountryProfileSheet = false

    let height: CGFloat
    let allowsComparison: Bool
    let showsCountryProfile: Bool
    var overviewOnly = false
    var onExpand: (() -> Void)? = nil

    private var compactLayout: Bool { horizontalSizeClass == .compact }

    private var contextEvents: [IntelligenceEvent] {
        if overviewOnly { return events }
        let current = events.filter { !$0.isArchived }
        guard let selected = model.selectedIntelligenceEvent,
              selected.id == model.selectedIntelligenceEventID else { return current }
        return [selected] + current.filter { $0.id != selected.id }
    }

    private var points: [CountryBubblePoint] {
        if overviewOnly {
            if let countries = model.intelligenceOverview?.countries {
                return countries.compactMap { item in
                    guard let coordinate = CountryCentroidLookup.coordinate(for: item.country_iso2) else { return nil }
                    return CountryBubblePoint(id: "overview-\(item.country_iso2)", iso: item.country_iso2,
                        valueLabel: "\(item.event_count) developments", detail: "Full selected period · \(item.high_priority_count) high priority",
                        magnitude: Double(item.attention_score ?? 0), colorValue: Double(item.attention_score ?? 0), rank: 0, coordinate: coordinate)
                }
            }
            let countries = Set(events.compactMap { $0.primary_country_iso2?.uppercased() })
            return countries.sorted().compactMap { country in
                guard let coordinate = CountryCentroidLookup.coordinate(for: country) else { return nil }
                let count = events.filter { $0.primary_country_iso2?.uppercased() == country }.count
                return CountryBubblePoint(id: "overview-\(country)", iso: country,
                    valueLabel: "\(count) events", detail: "In the selected development list",
                    magnitude: Double(count), colorValue: Double(count), rank: 0, coordinate: coordinate)
            }
        }
        return SignalMapDataBuilder.points(
            for: mode, region: region,
            countryStats: overviewOnly ? [] : model.countryStats,
            podcasts: overviewOnly ? [] : model.podcasts,
            weather: overviewOnly ? [] : model.weather,
            countryMarkets: overviewOnly ? [] : model.countryMarkets,
            events: contextEvents,
            leadership: overviewOnly ? [] : model.leadership,
            transport: overviewOnly ? nil : model.signalTransportOverview
        )
    }

    private var highest: CountryBubblePoint? { points.first }

    private var mappedEvents: [IntelligenceEvent] {
        mode == .transport ? [] : locatedEvents
    }

    private var locatedEvents: [IntelligenceEvent] {
        let bounds = region.geographicBounds
        return contextEvents
            .filter { event in
                guard let latitude = event.latitude,
                      let longitude = event.longitude,
                      latitude.isFinite,
                      longitude.isFinite else { return false }
                let locationType = event.location_type?
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                    .lowercased()
                if let locationType,
                   ["country", "country_centroid", "admin", "admin1", "administrative_area"].contains(locationType) {
                    return false
                }
                if let country = event.primary_country_iso2, !region.contains(country) {
                    return false
                }
                return longitude >= bounds.minLon && longitude <= bounds.maxLon &&
                    latitude >= bounds.minLat && latitude <= bounds.maxLat
            }
            .sorted {
                if ($0.id == model.selectedIntelligenceEventID) != ($1.id == model.selectedIntelligenceEventID) {
                    return $0.id == model.selectedIntelligenceEventID
                }
                if severityRank($0.severity) != severityRank($1.severity) {
                    return severityRank($0.severity) > severityRank($1.severity)
                }
                return $0.relevance_score > $1.relevance_score
            }
    }

    var body: some View {
        DashboardCard {
            VStack(alignment: .leading, spacing: 12) {
                mapHeader
                if !overviewOnly {
                    mapControls
                    scopeIndicator
                }

                ZStack(alignment: .topLeading) {
                    NativeSignalMap(
                        points: points,
                        events: mappedEvents,
                        mode: mode,
                        mapRegion: region,
                        compactPresentation: compactLayout,
                        selectedCountry: model.selectedCountry,
                        comparisonCountry: comparisonCountry,
                        pinnedCountry: pinnedCountry,
                        featuredCountry: mode == .signals ? highest?.iso : nil,
                        transportEntities: mode == .transport ? (model.transportOverview?.entities ?? []) : [],
                        resetToken: resetToken,
                        onSelectCountry: selectCountry,
                        onSelectEvent: selectEvent
                    )
                    .frame(height: height)
                    .clipShape(RoundedRectangle(cornerRadius: 12))
                    .overlay(
                        RoundedRectangle(cornerRadius: 12)
                            .stroke(ClaritasPalette.shellBorderStrong(for: colorScheme), lineWidth: 1)
                    )

                    if !overviewOnly, !compactLayout, mode == .signals, let highest {
                        Button {
                            selectCountry(highest.iso)
                        } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                Text("HIGHEST SIGNAL RELEVANCE")
                                    .font(.caption2.weight(.bold))
                                    .tracking(1.4)
                                    .foregroundStyle(ClaritasPalette.shellAccent(for: colorScheme))
                                Text("\(highest.iso) · \(highest.valueLabel)")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(ClaritasPalette.shellInk(for: colorScheme))
                                Text(highest.detail)
                                    .font(.caption2)
                                    .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                                    .lineLimit(2)
                            }
                            .frame(maxWidth: height >= 440 ? 240 : 178, alignment: .leading)
                            .padding(10)
                            .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 10))
                            .overlay(alignment: .leading) {
                                Rectangle()
                                    .fill(ClaritasPalette.shellAccent(for: colorScheme))
                                    .frame(width: 3)
                            }
                        }
                        .buttonStyle(.plain)
                        .padding(10)
                    }
                }

                SignalMapInteractionKey(mode: mode, overviewOnly: overviewOnly)
                if !overviewOnly {
                    HStack(spacing: 10) {
                        if mode == .transport {
                            Label("\(model.transportOverview?.entities.count ?? 0) scoped movements", systemImage: "location.north.line")
                            Label("\(points.count) country links", systemImage: "link")
                        } else {
                            Label("\(mappedEvents.count) events", systemImage: "dot.radiowaves.left.and.right")
                            Label("\(mappedEvents.filter(\.earth_observation_available).count) satellite-backed", systemImage: "sensor.tag.radiowaves.forward")
                        }
                        Spacer()
                        if eventLoadError != nil {
                            Button("Retry events") { Task { await loadEvents() } }
                                .frame(minHeight: ClaritasLayout.minimumTouchTarget)
                                .disabled(eventLoading)
                                .foregroundStyle(ClaritasPalette.negativeText(for: colorScheme))
                        }
                    }
                    .font(.caption)
                    .foregroundStyle(.secondary)
                }
                if !overviewOnly, mode != .transport, model.isRefreshingCountryStats && model.countryStats.isEmpty {
                    ProgressView("Loading country coverage")
                        .font(.caption)
                } else if !overviewOnly, mode != .transport, model.countryStatsLoadError != nil {
                    HStack(alignment: .center, spacing: 8) {
                        Label(model.countryStats.isEmpty ? "News coverage unavailable" : "Showing earlier news coverage", systemImage: "exclamationmark.triangle")
                            .font(.caption)
                            .foregroundStyle(ClaritasPalette.negativeText(for: colorScheme))
                        Spacer()
                        Button("Retry") { Task { await model.refreshCountryStats() } }
                            .font(.caption.weight(.semibold))
                            .frame(minHeight: ClaritasLayout.minimumTouchTarget)
                            .disabled(model.isRefreshingCountryStats)
                    }
                }

                if !overviewOnly, !compactLayout, mode == .signals {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text("Relevance model")
                            .font(.caption.weight(.semibold))
                        Text("News 30% · events 25% · transport 15% · weather 10% · markets 10% · podcasts 10% · breadth bonus")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(2)
                        Spacer(minLength: 0)
                    }
                }

                if let selected = selectedPoint {
                    Divider()
                    HStack(alignment: .top, spacing: 12) {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(comparisonCountry == selected.iso ? "Comparison" : "Selected country")
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(.secondary)
                            Text("\(selected.iso) · \(selected.valueLabel)")
                                .font(.headline.monospacedDigit())
                            Text(selected.detail)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        Spacer()
                        if pinnedCountry == selected.iso {
                            Label("Pinned", systemImage: "pin.fill")
                                .font(.caption)
                                .foregroundStyle(ClaritasPalette.shellAccent(for: colorScheme))
                        }
                        Button {
                            profileCountry = selected.iso
                            showsCountryProfileSheet = true
                        } label: {
                            Label("Country profile", systemImage: "rectangle.and.text.magnifyingglass")
                        }
                        .buttonStyle(.borderedProminent)
                        .font(.caption)
                    }
                }

                if showsCountryProfile, model.selectedCountry != nil {
                    Divider()
                    CountryProfileView(selectedCountry: model.selectedCountry)
                }
            }
        }
        .onAppear {
            let resolved = SignalMapMode(rawValue: storedMode) ?? .signals
            mode = overviewOnly || model.selectedIntelligenceEventID != nil ? .signals : resolved
            storedMode = resolved.rawValue
        }
        .task(id: "\(mode.rawValue)|\(model.authStatus.rawValue)|\(model.selectedCountry ?? "global")") {
            guard !overviewOnly else { return }
            if mode == .signals { await model.refreshIntelligenceOverview() }
            else { await model.loadOptionalContext(mode.rawValue) }
        }
        .onChange(of: model.selectedIntelligenceEvent) { event in
            guard let event else { return }
            if mode == .transport { mode = .signals }
            let bounds = region.geographicBounds
            if let country = event.primary_country_iso2, !region.contains(country) {
                region = .global
            } else if let longitude = event.longitude, let latitude = event.latitude,
                      longitude < bounds.minLon || longitude > bounds.maxLon || latitude < bounds.minLat || latitude > bounds.maxLat {
                region = .global
            }
        }
        .sheet(isPresented: $showsCountryProfileSheet) {
            NavigationStack {
                BrandBackground {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 14) {
                            mapCountryContextCard
                            CountryProfileView(selectedCountry: profileCountry ?? model.selectedCountry)
                                .padding(16)
                                .brandGlass(cornerRadius: ClaritasLayout.panelRadius, elevated: true)

                            countryProfileActions
                        }
                        .padding(16)
                    }
                }
                .navigationTitle(countryProfileTitle)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Done") { showsCountryProfileSheet = false }
                    }
                }
            }
            .presentationDetents(
                compactLayout
                    ? Set([PresentationDetent.medium, .large])
                    : Set([PresentationDetent.large])
            )
            .presentationDragIndicator(.visible)
        }
    }

    private var countryProfileTitle: String {
        guard let iso = (profileCountry ?? model.selectedCountry)?.uppercased() else {
            return "Country profile"
        }
        return Locale(identifier: "en_US").localizedString(forRegionCode: iso) ?? iso
    }

    private var countryProfileActions: some View {
        HStack(spacing: 10) {
            profileAction("Related news", icon: "newspaper", destination: "news")
            profileAction("Investigate", icon: "scope", destination: "intelligence")
            profileAction("Transport", icon: "point.topleft.down.to.point.bottomright.curvepath", destination: "transport")
        }
    }

    private var mapCountryContextCard: some View {
        let iso = (profileCountry ?? model.selectedCountry)?.uppercased()
        let point = points.first { $0.iso == iso }
        let countryEvents = events.filter { $0.primary_country_iso2?.uppercased() == iso }
        let latest = countryEvents.map(\.last_activity_time).max()
        return BrandCard(title: "Map signal context", icon: "map") {
            VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .top, spacing: 10) {
                    profileMetric("Layer", mode.label, mode.legend)
                    profileMetric("Intensity", point?.valueLabel ?? "—", point?.detail ?? "No mapped value")
                    profileMetric("Events", "\(countryEvents.count)", "\(countryEvents.filter(\.earth_observation_available).count) with imagery")
                }
                if let latest {
                    Label(
                        "Latest mapped event activity \(latest.formatted(date: .abbreviated, time: .standard))",
                        systemImage: "clock"
                    )
                    .font(.caption)
                    .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                }
                Text("The country colour is relative to the current map layer and region; it is a prioritisation aid, not an absolute risk rating.")
                    .font(.caption2)
                    .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
            }
        }
    }

    private func profileMetric(_ label: String, _ value: String, _ detail: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(label.uppercased())
                .font(.system(size: 8, weight: .bold))
                .tracking(0.9)
                .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
            Text(value)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(ClaritasPalette.shellInk(for: colorScheme))
            Text(detail)
                .font(.caption2)
                .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                .lineLimit(2)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func profileAction(_ title: String, icon: String, destination: String) -> some View {
        Button {
            showsCountryProfileSheet = false
            NotificationCenter.default.post(
                name: .claritasWatchOpenDestination,
                object: destination,
                userInfo: ["country": profileCountry ?? model.selectedCountry ?? ""]
            )
        } label: {
            Label(title, systemImage: icon)
                .lineLimit(1)
                .minimumScaleFactor(0.75)
                .frame(maxWidth: .infinity)
        }
        .buttonStyle(.bordered)
    }

    private var scopeIndicator: some View {
        let selected = model.selectedCountry?.uppercased()
        let effective = mode == .transport ? model.transportFocusCountry?.uppercased() : selected
        let name = effective.flatMap { Locale(identifier: "en_US").localizedString(forRegionCode: $0) }
        let timestamp = mode == .transport
            ? model.transportOverview?.generatedDate?.formatted(date: .abbreviated, time: .standard)
            : nil
        let scopeTitle: String
        if let effective {
            scopeTitle = "Current country scope · \(name ?? effective) (\(effective))"
        } else {
            scopeTitle = "Global map scope"
        }
        let scopeDetail: String
        if mode == .transport, model.isRefreshingTransport {
            scopeDetail = "Loading current aircraft and vessel positions for this country…"
        } else if mode == .transport, let error = model.transportLoadError {
            scopeDetail = "Transport coverage is temporarily unavailable · \(error)"
        } else if mode == .transport {
            scopeDetail = "Transport positions and totals are filtered to this scope\(timestamp.map { " · updated \($0)" } ?? "")"
        } else {
            scopeDetail = "Selecting a country filters its reporting, events, imagery, weather, markets, and transport"
        }
        return HStack(spacing: 8) {
            Image(systemName: effective == nil ? "globe" : "scope")
                .foregroundStyle(ClaritasPalette.shellAccent(for: colorScheme))
            VStack(alignment: .leading, spacing: 1) {
                Text(scopeTitle)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(ClaritasPalette.shellInk(for: colorScheme))
                Text(scopeDetail)
                    .font(.caption2)
                    .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                    .lineLimit(2)
            }
            Spacer(minLength: 0)
            if selected != nil {
                Button("Clear") { resetMapState() }
                    .font(.caption.weight(.semibold))
                    .buttonStyle(.bordered)
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .background(
            ClaritasPalette.shellBackgroundElevated(for: colorScheme),
            in: RoundedRectangle(cornerRadius: 10)
        )
        .overlay(
            RoundedRectangle(cornerRadius: 10)
                .stroke(ClaritasPalette.shellBorder(for: colorScheme), lineWidth: 1)
        )
    }

    @ViewBuilder
    private var mapHeader: some View {
        if overviewOnly {
            HStack(alignment: .center, spacing: 12) {
                VStack(alignment: .leading, spacing: 3) {
                    Text("World map").font(.headline)
                    Text(model.intelligenceOverview?.snapshot?.isWarming == true ? "Preparing map…"
                         : "\(mappedEvents.count) located developments · \(model.overviewScope.windowLabel)")
                        .font(.caption).foregroundStyle(.secondary)
                }
                Spacer(minLength: 8)
                if let onExpand {
                    Button(action: onExpand) {
                        Image(systemName: "arrow.up.left.and.arrow.down.right")
                            .frame(minWidth: 44, minHeight: 44)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Expand map")
                }
            }
        } else if compactLayout {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(overviewOnly ? "WORLD · \(model.overviewScope.windowLabel.uppercased())" : "GLOBAL SIGNAL MAP")
                        .font(.caption2.weight(.bold))
                        .tracking(1.2)
                        .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                    Text(mode == .transport
                         ? "\(model.transportOverview?.entities.count ?? 0) movements · \(points.count) country links"
                         : "\(mappedEvents.count) located · \(mappedEvents.filter(\.earth_observation_available).count) with imagery")
                        .font(.headline)
                        .foregroundStyle(ClaritasPalette.shellInk(for: colorScheme))
                }
                Spacer()
                if let onExpand {
                    Button(action: onExpand) {
                        Image(systemName: "arrow.up.left.and.arrow.down.right")
                            .frame(width: 32, height: 32)
                    }
                    .buttonStyle(.bordered)
                    .accessibilityLabel("Expand map")
                }
                if eventLoadError != nil {
                    Image(systemName: "exclamationmark.triangle")
                        .foregroundStyle(ClaritasPalette.negativeText(for: colorScheme))
                        .accessibilityLabel("Event map is retrying")
                }
            }
        } else {
            BrandSectionHeader(
                kicker: overviewOnly ? "Same scope as latest developments" : "Global signal picture",
                title: overviewOnly ? "World events" : mode == .transport
                    ? "\(model.transportOverview?.entities.count ?? 0) movements · \(mode.title)"
                    : "\(mappedEvents.count) located events · \(mode.title)",
                detail: overviewOnly ? nil : mode == .transport
                    ? "Aircraft and vessel positions are limited to the selected country relationship scope and current provider coverage."
                    : "Country colour combines news, events, markets, weather, transport and podcast prevalence; dots open canonical event evidence."
            )
        }
    }

    @ViewBuilder
    private var mapControls: some View {
        if compactLayout {
            HStack(spacing: 8) {
                Menu {
                    Picker("Map layer", selection: $mode) {
                        ForEach(SignalMapMode.allCases) { item in
                            Text(item.label).tag(item)
                        }
                    }
                } label: {
                    Label(mode.label, systemImage: "square.3.layers.3d")
                }
                .buttonStyle(.bordered)

                Menu {
                    Picker("Region", selection: $region) {
                        ForEach(SignalMapRegion.allCases) { item in
                            Text(item.label).tag(item)
                        }
                    }
                } label: {
                    Label(region.label, systemImage: "globe")
                }
                .buttonStyle(.bordered)

                Spacer()
                Button {
                    resetMapState()
                } label: {
                    Image(systemName: "arrow.counterclockwise")
                        .frame(minWidth: 30)
                }
                .buttonStyle(.bordered)
                .accessibilityLabel("Reset map")
            }
            .font(.caption)
            .onChange(of: mode) { next in
                storedMode = next.rawValue
                clearComparison()
            }
            .onChange(of: region) { _ in
                clearComparison()
                resetToken += 1
            }
        } else {
            Picker("Map layer", selection: $mode) {
                ForEach(SignalMapMode.allCases) { item in
                    Text(item.label).tag(item)
                }
            }
            .pickerStyle(.segmented)
            .onChange(of: mode) { next in
                storedMode = next.rawValue
                clearComparison()
            }

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(SignalMapRegion.allCases) { item in
                        Button(item.label) {
                            region = item
                            clearComparison()
                            resetToken += 1
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.regular)
                        .frame(minHeight: ClaritasLayout.minimumTouchTarget)
                        .tint(region == item ? ClaritasPalette.shellAccentSecondary(for: colorScheme) : nil)
                    }
                }
            }

            HStack(spacing: 8) {
                if allowsComparison {
                    Button {
                        compareMode.toggle()
                        if !compareMode { comparisonCountry = nil }
                    } label: {
                        Label(compareMode ? "Comparing" : "Compare", systemImage: "square.split.2x1")
                    }
                    .buttonStyle(.bordered)
                    .tint(compareMode ? ClaritasPalette.shellAccentSecondary(for: colorScheme) : nil)
                }

                Button {
                    pinnedCountry = model.selectedCountry?.uppercased()
                } label: {
                    Label(
                        pinnedCountry == nil ? "Pin selection" : "Pinned \(pinnedCountry!)",
                        systemImage: pinnedCountry == nil ? "pin" : "pin.fill"
                    )
                }
                .buttonStyle(.bordered)
                .disabled(model.selectedCountry == nil)

                Spacer()
                Button { resetMapState() } label: {
                    Label("Reset", systemImage: "arrow.counterclockwise")
                }
                .buttonStyle(.bordered)
            }
            .font(.caption)
        }
    }

    private func resetMapState() {
        model.selectedCountry = nil
        model.selectedIntelligenceEventID = nil
        comparisonCountry = nil
        pinnedCountry = nil
        compareMode = false
        region = .global
        resetToken += 1
    }

    private var selectedPoint: CountryBubblePoint? {
        let iso = (comparisonCountry ?? model.selectedCountry)?.uppercased()
        return points.first { $0.iso == iso }
    }

    private func selectCountry(_ iso: String) {
        let normalized = iso.uppercased()
        if compareMode,
           let primary = model.selectedCountry?.uppercased(),
           primary != normalized {
            comparisonCountry = normalized
            return
        }
        if model.selectedCountry?.uppercased() != normalized {
            model.selectedIntelligenceEventID = nil
        }
        model.selectedCountry = normalized
        profileCountry = normalized
        showsCountryProfileSheet = true
        comparisonCountry = nil
    }

    private func clearComparison() {
        comparisonCountry = nil
        compareMode = false
    }

    private func severityRank(_ severity: IntelligenceSeverity) -> Int {
        switch severity {
        case .critical: return 4
        case .high: return 3
        case .medium: return 2
        case .low: return 1
        }
    }

    private func selectEvent(_ event: IntelligenceEvent) {
        model.selectIntelligenceEvent(event)
        NotificationCenter.default.post(
            name: .claritasWatchOpenDestination,
            object: "intelligence",
            userInfo: ["eventID": event.id]
        )
    }

    @MainActor
    private func loadEvents() async {
        await model.refreshIntelligenceOverview(force: true)
    }
}

private enum SignalMapDataBuilder {
    static func points(
        for mode: SignalMapMode,
        region: SignalMapRegion,
        countryStats: [CountryStat],
        podcasts: [PodcastEpisode],
        weather: [CountryWeather],
        countryMarkets: [CountryMarketOverview],
        events: [IntelligenceEvent],
        leadership: [CountryLeadership],
        transport: TransportOverview?
    ) -> [CountryBubblePoint] {
        let raw: [CountryBubblePoint]
        switch mode {
        case .signals:
            raw = signalPoints(
                countryStats: countryStats,
                podcasts: podcasts,
                weather: weather,
                countryMarkets: countryMarkets,
                events: events,
                transport: transport
            )
        case .news:
            raw = countryStats.map { stat in
                let publisherDetail = stat.provider_count.map {
                    " · \($0) \($0 == 1 ? "publisher" : "publishers")"
                } ?? ""
                let verifiedDetail = stat.verified_count.map {
                    " · \($0) publisher-timed"
                } ?? ""
                return point(
                    id: "news-\(stat.country)",
                    iso: stat.country,
                    valueLabel: "\(stat.count)",
                    detail: "\(stat.count) assessed mapped \(stat.count == 1 ? "story" : "stories")\(verifiedDetail)\(publisherDetail)",
                    magnitude: Double(max(stat.count, 1))
                )
            }
        case .weather:
            raw = weather.map { row in
                let temperature = row.temp_c ?? 0
                let severity = max(abs(temperature - 20), 1)
                return point(
                    id: "weather-\(row.country)",
                    iso: row.country,
                    valueLabel: row.temp_c.map { String(format: "%.0f°C", $0) } ?? "—",
                    detail: "\(row.weather_main ?? "Current conditions") · \(Int(row.humidity ?? 0))% humidity",
                    magnitude: severity,
                    colorValue: temperature
                )
            }
        case .leadership:
            raw = leadership.map { row in
                let names = row.roles.map(\.person_name).filter { !$0.isEmpty }
                return point(
                    id: "leadership-\(row.country)",
                    iso: row.country,
                    valueLabel: "\(max(row.roles.count, 1))",
                    detail: names.isEmpty ? "Leadership record" : names.joined(separator: " · "),
                    magnitude: Double(max(row.roles.count, 1))
                )
            }
        case .transport:
            raw = (transport?.countries ?? []).map { country in
                let aircraft = country.aviation.active
                let vessels = country.maritime.active
                return point(
                    id: "transport-\(country.country)",
                    iso: country.country,
                    valueLabel: "\(country.active_count)",
                    detail: "\(aircraft) aircraft · \(vessels) vessels · current scoped coverage",
                    magnitude: Double(max(country.active_count, 1))
                )
            }
        }

        return raw
            .filter { region.contains($0.iso) && CountryCentroidLookup.coordinate(for: $0.iso) != nil }
            .sorted {
                $0.magnitude == $1.magnitude
                    ? $0.iso < $1.iso
                    : $0.magnitude > $1.magnitude
            }
            .enumerated()
            .map { index, item in
                CountryBubblePoint(
                    id: item.id,
                    iso: item.iso,
                    valueLabel: item.valueLabel,
                    detail: item.detail,
                    magnitude: item.magnitude,
                    colorValue: item.colorValue,
                    rank: index + 1,
                    coordinate: item.coordinate
                )
            }
    }

    private static func signalPoints(
        countryStats: [CountryStat],
        podcasts: [PodcastEpisode],
        weather: [CountryWeather],
        countryMarkets: [CountryMarketOverview],
        events: [IntelligenceEvent],
        transport: TransportOverview?
    ) -> [CountryBubblePoint] {
        let newsByCountry = Dictionary(
            uniqueKeysWithValues: countryStats.map { ($0.country.uppercased(), $0.count) }
        )
        var weatherByCountry: [String: CountryWeather] = [:]
        for row in weather {
            let iso = row.country.uppercased()
            if let current = weatherByCountry[iso],
               (current.observedDate ?? .distantPast) >= (row.observedDate ?? .distantPast) {
                continue
            }
            weatherByCountry[iso] = row
        }
        let marketByCountry = Dictionary(uniqueKeysWithValues: countryMarkets.map { ($0.country.uppercased(), $0) })
        var eventsByCountry: [String: (count: Int, relevance: Double)] = [:]
        for event in events where !event.isArchived {
            guard let iso = event.primary_country_iso2?.uppercased(), iso.count == 2 else { continue }
            let current = eventsByCountry[iso] ?? (0, 0)
            eventsByCountry[iso] = (current.count + 1, max(current.relevance, event.relevance_score))
        }
        let transportByCountry = Dictionary(
            uniqueKeysWithValues: (transport?.countries ?? []).map { ($0.country.uppercased(), $0) }
        )

        var podcastByCountry: [String: (count: Int, score: Double)] = [:]
        for episode in podcasts {
            for signal in episode.signals {
                let riskBase: Double
                switch signal.risk_level?.lowercased() {
                case "critical": riskBase = 100
                case "high": riskBase = 82
                case "medium": riskBase = 60
                case "low": riskBase = 38
                default: riskBase = 32
                }
                let score = riskBase * (0.65 + (signal.confidence ?? 0.55) * 0.35)
                for country in signal.countries {
                    let iso = country.uppercased()
                    guard iso.count == 2 else { continue }
                    let current = podcastByCountry[iso] ?? (0, 0)
                    podcastByCountry[iso] = (current.count + 1, max(current.score, score))
                }
            }
        }

        let countries = Set(newsByCountry.keys)
            .union(weatherByCountry.keys)
            .union(marketByCountry.keys)
            .union(eventsByCountry.keys)
            .union(transportByCountry.keys)
            .union(podcastByCountry.keys)
        let maxNews = Double(max(newsByCountry.values.max() ?? 1, 1))
        let maxMarket = max(
            marketByCountry.values.map { abs($0.composite_change_percent ?? $0.index_change_percent ?? $0.fx_change_percent ?? 0) }.max() ?? 1,
            1
        )
        let maxTransport = Double(max(transportByCountry.values.map(\.active_count).max() ?? 1, 1))

        return countries.compactMap { iso in
            var domains: [String] = []
            let newsCount = newsByCountry[iso] ?? 0
            let newsRelevance = newsCount > 0
                ? log1p(Double(newsCount)) / log1p(maxNews)
                : 0
            if newsCount > 0 { domains.append("news") }

            let currentWeather = weatherByCountry[iso]
            let temperatureSeverity = currentWeather?.temp_c.map {
                min(1, max(0, (abs($0 - 20) - 8) / 24))
            } ?? 0
            let humiditySeverity = currentWeather?.humidity.map {
                min(1, max(0, ($0 - 75) / 25))
            } ?? 0
            let windSeverity = currentWeather?.wind_speed.map { min(1, $0 / 25) } ?? 0
            let weatherRelevance = max(temperatureSeverity, max(humiditySeverity, windSeverity))
            if weatherRelevance > 0 { domains.append("weather") }

            let market = marketByCountry[iso]
            let marketMove = abs(market?.composite_change_percent ?? market?.index_change_percent ?? market?.fx_change_percent ?? 0)
            let marketRelevance = market == nil ? 0 : marketMove / maxMarket
            if market != nil { domains.append("markets") }

            let countryEvents = eventsByCountry[iso]
            let eventRelevance = countryEvents.map {
                min(1, ($0.relevance + min(20, log1p(Double($0.count)) * 6)) / 100)
            } ?? 0
            if countryEvents != nil { domains.append("events") }

            let countryTransport = transportByCountry[iso]
            let transportRelevance = countryTransport.map {
                log1p(Double($0.active_count)) / log1p(maxTransport)
            } ?? 0
            if countryTransport != nil { domains.append("transport") }

            let podcast = podcastByCountry[iso]
            let podcastRelevance = podcast.map {
                min(1, ($0.score + min(18, Double($0.count * 3))) / 100)
            } ?? 0
            if podcast != nil { domains.append("podcast") }

            let breadthBonus = Double(max(0, domains.count - 1) * 2)
            let relevance = min(
                100,
                round(
                    newsRelevance * 30 +
                    eventRelevance * 25 +
                    transportRelevance * 15 +
                    weatherRelevance * 10 +
                    marketRelevance * 10 +
                    podcastRelevance * 10 +
                    breadthBonus
                )
            )
            guard relevance > 0 else { return nil }

            var drivers: [String] = []
            if newsCount > 0 { drivers.append("\(newsCount) stories") }
            if let countryEvents { drivers.append("\(countryEvents.count) events") }
            if let countryTransport { drivers.append("\(countryTransport.active_count) transport links") }
            if let podcast { drivers.append("\(podcast.count) podcast signals") }
            if let currentWeather, weatherRelevance > 0 {
                drivers.append(currentWeather.temp_c.map { String(format: "%.0f°C", $0) } ?? "weather")
            }
            if let market {
                drivers.append("\(market.country) \(String(format: "%+.1f%%", market.composite_change_percent ?? market.index_change_percent ?? market.fx_change_percent ?? 0))")
            }
            return point(
                id: "signals-\(iso)",
                iso: iso,
                valueLabel: "\(Int(relevance))/100",
                detail: "\(domains.count) linked \(domains.count == 1 ? "domain" : "domains") · \(drivers.prefix(2).joined(separator: " · "))",
                magnitude: relevance
            )
        }
    }

    private static func point(
        id: String,
        iso: String,
        valueLabel: String,
        detail: String,
        magnitude: Double,
        colorValue: Double? = nil
    ) -> CountryBubblePoint {
        let normalized = iso.uppercased()
        return CountryBubblePoint(
            id: id,
            iso: normalized,
            valueLabel: valueLabel,
            detail: detail,
            magnitude: magnitude,
            colorValue: colorValue ?? magnitude,
            rank: 0,
            coordinate: CountryCentroidLookup.coordinate(for: normalized) ??
                CLLocationCoordinate2D(latitude: 0, longitude: 0)
        )
    }
}

/// The map is the workspace. Context moves over it without replacing the map
/// or resetting the user's zoom when a development is opened or dismissed.
struct WorldMapWorkspace: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.scenePhase) private var scenePhase
    @State private var panelStop = 1
    @State private var wideContext = false
    @GestureState private var panelDrag: CGFloat = 0
    @State private var profileCountry: String?
    @State private var countryContextExpanded = false
    var refreshesAutomatically = true
    @State private var showsBriefing = false
    @State private var exploration = "developments"
    @State private var transportMap: TransportMapSnapshot?
    @State private var transportSelection = TransportVisualSelection()
    @State private var mappedTransportEntity: TransportEntity?
    @State private var keepsTransportScope = false
    @State private var eventCountries: [String] = []
    @State private var topicSearch = ""
    private var currentTransport: TransportMapSnapshot? { transportMap?.country == model.selectedCountry && transportMap?.selectionKey == transportSelection.key ? transportMap : nil }

    init(refreshesAutomatically: Bool = true, briefingInitiallyOpen: Bool = false) {
        var briefing = briefingInitiallyOpen
        var reviewContext = false
        #if DEBUG
        let arguments = ProcessInfo.processInfo.arguments
        briefing = briefing || arguments.contains("-qa-briefing-snapshot")
        reviewContext = arguments.contains("-qa-country-snapshot") || arguments.contains("-qa-event-snapshot")
            || arguments.contains("-qa-transport-snapshot") || arguments.contains("-qa-markets-snapshot")
        self.refreshesAutomatically = refreshesAutomatically && !arguments.contains("-qa-map-snapshot")
        #else
        self.refreshesAutomatically = refreshesAutomatically
        #endif
        _showsBriefing = State(initialValue: briefing)
        _panelStop = State(initialValue: briefing || reviewContext ? 2 : 1)
        _wideContext = State(initialValue: briefing || reviewContext)
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-qa-transport-snapshot") { _exploration = State(initialValue: "transport") }
        if ProcessInfo.processInfo.arguments.contains("-qa-map-focus") { _panelStop = State(initialValue:0); _wideContext = State(initialValue:false) }
        if ProcessInfo.processInfo.arguments.contains("-qa-markets-snapshot") { _exploration = State(initialValue: "developments") }
        if ProcessInfo.processInfo.arguments.contains("-qa-markets-snapshot") { _countryContextExpanded = State(initialValue: true) }
        #endif
    }

    private var points: [CountryBubblePoint] {
        if exploration == "transport" {
            return (currentTransport?.countries ?? [:]).sorted{$0.value > $1.value}.enumerated().compactMap { index, row in
                guard let coordinate = CountryCentroidLookup.coordinate(for:row.key) else { return nil }
                return CountryBubblePoint(id:"transport-\(row.key)",iso:row.key,valueLabel:"\(row.value) linked samples",detail:"Selected transport activity",magnitude:Double(row.value),colorValue:Double(row.value),rank:index+1,coordinate:coordinate)
            }
        }
        if model.selectedIntelligenceEventID != nil, eventCountries.count > 1 {
            return eventCountries.enumerated().compactMap { index, iso in
                guard let coordinate = CountryCentroidLookup.coordinate(for:iso) else { return nil }
                return CountryBubblePoint(id:"event-link-\(iso)",iso:iso,valueLabel:"Source-linked country",detail:"Event location link, not proof of causation",magnitude:100,colorValue:100,rank:index+1,coordinate:coordinate)
            }
        }
        if model.selectedCountry != nil, model.intelligenceOverview?.matches(scope:model.overviewScope) == true,
           let links = model.intelligenceOverview?.country_links, !links.isEmpty {
            let peak = Double(links.map(\.event_count).max() ?? 1)
            return links.enumerated().compactMap { index, link in
                guard let coordinate = CountryCentroidLookup.coordinate(for:link.country_iso2) else { return nil }
                return CountryBubblePoint(id:"scope-link-\(link.country_iso2)",iso:link.country_iso2,valueLabel:"\(link.event_count) linked developments",detail:"Explicit locations in selected developments, not proof of impact",magnitude:Double(link.event_count),colorValue:100 * CountryLinkHeatScale.intensity(value:Double(link.event_count),maximum:peak),rank:index+1,coordinate:coordinate)
            }
        }
        return (model.intelligenceOverview?.countries ?? []).sorted { ($0.attention_score ?? 0) > ($1.attention_score ?? 0) }.enumerated().compactMap { index, country in
            guard let coordinate = CountryCentroidLookup.coordinate(for: country.country_iso2) else { return nil }
            return CountryBubblePoint(id: "overview-\(country.country_iso2)", iso: country.country_iso2,
                valueLabel: "\(country.attention_score ?? 0)/100 relevance", detail: "\(country.event_count) updates · \(country.high_priority_count) high priority",
                magnitude: Double(country.attention_score ?? 0), colorValue: Double(country.attention_score ?? 0), rank: index + 1, coordinate: coordinate)
        }
    }

    private var events: [IntelligenceEvent] {
        let overview = model.intelligenceOverview
        var candidates = overview?.mappedEvents ?? []
        if let event = model.selectedIntelligenceEvent, !candidates.contains(where: { $0.id == event.id }) {
            candidates.append(event)
        }
        return candidates.filter { $0.overviewMapCoordinate != nil }
    }

    var body: some View {
        GeometryReader { geometry in
            let wide = SignalMapLayout.usesSidebar(width: Double(geometry.size.width), height: Double(geometry.size.height))
            let sideWidth = CGFloat(SignalMapLayout.contextWidth(width: Double(geometry.size.width), expanded: wideContext))
            let workspaceHeight = max(0, geometry.size.height - 60)
            let stops = SignalMapLayout.sheetStops(height: Double(workspaceHeight)).map { CGFloat($0) }
            let dockWidth = panelStop == 0 ? CGFloat(56) : sideWidth
            let panelHeight = min(stops[2], max(stops[0], stops[panelStop] - panelDrag))
            VStack(spacing: 0) {
                overviewStatus(wide: wide).frame(height: 60)
            ZStack(alignment: wide ? .topTrailing : .bottom) {
                ClaritasPalette.mapBackground(for: colorScheme).ignoresSafeArea()
                NativeSignalMap(points: points, events: exploration == "transport" ? [] : events, mode: exploration == "transport" ? .transport : .signals, mapRegion: .global,
                    compactPresentation: geometry.size.width < 600, selectedCountry: model.selectedCountry,
                    comparisonCountry: nil, pinnedCountry: nil, featuredCountry: nil,
                    transportEntities: exploration == "transport" ? currentTransport?.positions?.entities.filter { mappedTransportEntity == nil || $0.id == mappedTransportEntity?.id } ?? [] : [], resetToken: 0, onSelectCountry: { exploration == "transport" ? selectTransportCountry($0) : selectCountry($0) },
                    onSelectEvent: { model.selectIntelligenceEvent($0); revealContext() },
                    immersive: true, satelliteCaptures: exploration == "transport" ? [] : model.intelligenceOverview?.satellite_captures ?? [], corridors: [],
                    onSelectTransportEntity: { mappedTransportEntity = $0 }, transportPorts: exploration == "transport" ? currentTransport?.ports ?? [] : [],
                    onSelectPort: { port in transportSelection = TransportVisualSelection(mode:.maritime,port:port.name) }, focusedTransportID: mappedTransportEntity?.id, selectedPort:transportSelection.port, overlayTrailingInset: wide ? dockWidth + 24 : 0)
                    // The reading panel floats over the same continuous map.
                    // Keep the map and its camera mounted while context changes.
                    .padding(.bottom, wide ? 0 : stops[panelStop == 0 ? 0 : 1] + 8)

                ZStack(alignment: .top) {
                    contextPanel(wide: wide)
                        .opacity(wide && panelStop == 0 ? 0 : 1)
                        .accessibilityHidden(wide && panelStop == 0)
                        .allowsHitTesting(!(wide && panelStop == 0))
                    if wide && panelStop == 0 {
                        VStack {
                            Button { panelStop = 1 } label: { Image(systemName: "sidebar.right").frame(width: 44, height: 44) }
                                .accessibilityLabel("Show context")
                            Spacer(minLength: 0)
                        }.padding(.top, 8)
                    }
                }
                    .frame(width: wide ? dockWidth : geometry.size.width, height: wide ? max(0, workspaceHeight - 24) : panelHeight)
                    .clipShape(RoundedRectangle(cornerRadius: 16))
                    .background(ClaritasPalette.shellBackground(for: colorScheme), in: RoundedRectangle(cornerRadius: 16))
                    .overlay { RoundedRectangle(cornerRadius: 16).stroke(ClaritasPalette.shellBorderStrong(for: colorScheme), lineWidth: 1) }
                    .shadow(color: .black.opacity(0.22), radius: 16, y: 4)
                    .padding(.top, wide ? 12 : 0)
                    .padding(.trailing, wide ? 12 : 0)
                    .overlay(alignment: .top) {
                        if !wide {
                            panelHandle
                                .gesture(DragGesture(minimumDistance: 10)
                                    .updating($panelDrag) { value, state, _ in state = value.translation.height }
                                    .onEnded { value in
                                        let target = stops[panelStop] - value.predictedEndTranslation.height
                                        withAnimation(.easeInOut(duration: 0.22)) {
                                            panelStop = stops.indices.min(by: { abs(stops[$0] - target) < abs(stops[$1] - target) }) ?? 1
                                        }
                                    })
                        }
                    }
            }
            .frame(width: geometry.size.width, height: workspaceHeight, alignment: wide ? .topTrailing : .bottom)
            .clipped()
            }
        }
        .task(id: "\(model.overviewScope.requestKey)|\(scenePhase == .active)") {
            guard refreshesAutomatically, scenePhase == .active else { return }
            while !Task.isCancelled {
                await model.refreshIntelligenceOverview()
                do { try await Task.sleep(nanoseconds: model.intelligenceOverview?.snapshot?.isWarming == true ? 15_000_000_000 : 120_000_000_000) }
                catch { return }
            }
        }
        .onChange(of: model.selectedIntelligenceEventID) { id in
            if id != nil { eventCountries = []; showsBriefing = false; exploration = "developments"; profileCountry = nil; revealContext() }
        }
        .onChange(of: model.selectedCountry) { country in
            transportMap = nil
            transportSelection = TransportVisualSelection()
            countryContextExpanded = false
            if !keepsTransportScope { exploration = "developments" }
            keepsTransportScope = false
            if model.selectedIntelligenceEventID == nil {
                showsBriefing = false; profileCountry = country
                if country != nil { revealContext() }
            }
        }
        .onAppear { topicSearch = model.overviewQuery; if model.selectedIntelligenceEventID == nil { profileCountry = model.selectedCountry } }
        .onChange(of:model.overviewQuery) { topicSearch = $0 }
        .onReceive(NotificationCenter.default.publisher(for: .claritasWatchOpenDestination)) { note in
            if let destination = note.object as? String, ["transport", "markets"].contains(destination) {
                exploration = destination == "transport" ? "transport" : "developments"
                countryContextExpanded = destination == "markets"
                showsBriefing = false; revealContext()
            }
        }
        .sheet(item: $mappedTransportEntity) { entity in
            NavigationStack {
                ScopeTransportEntityReader(entity: entity)
                    .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { mappedTransportEntity = nil } } }
            }
        }
    }

    private var panelHandle: some View {
        Button {
            withAnimation(.easeInOut(duration: 0.22)) { panelStop = (panelStop + 1) % 3 }
        } label: {
            Capsule().fill(.secondary.opacity(0.45)).frame(width: 36, height: 4)
                .frame(maxWidth: .infinity).frame(height: 28).contentShape(Rectangle())
        }.buttonStyle(.plain)
        .accessibilityLabel("Resize context panel")
        .accessibilityValue(["Map focus", "Map and context", "Full context"][panelStop])
        .accessibilityAdjustableAction { direction in
            withAnimation(.easeInOut(duration: 0.22)) {
                if direction == .increment { panelStop = min(2, panelStop + 1) }
                else if direction == .decrement { panelStop = max(0, panelStop - 1) }
            }
        }
    }

    private func overviewStatus(wide: Bool) -> some View {
        let overview = model.intelligenceOverview?.matches(scope: model.overviewScope) == true ? model.intelligenceOverview : nil
        return HStack(spacing: 0) {
            if wide {
                Text(model.selectedCountry.map(countryName) ?? "Global coverage")
                    .font(.caption.weight(.medium)).foregroundStyle(.secondary)
                    .padding(.horizontal, 16)
                Spacer(minLength: 0)
            }
            overviewMetric("Developments", value: overview?.summary.event_count)
            overviewMetric("High priority", value: overview?.summary.high_priority_count)
                .overlay(alignment: .top) { Rectangle().fill(ClaritasPalette.shellAccent(for: colorScheme)).frame(height: 2) }
            overviewMetric("Places", value: overview?.summary.location_count)
        }
        .background(ClaritasPalette.shellBackgroundElevated(for: colorScheme))
        .overlay(alignment: .bottom) { Rectangle().fill(ClaritasPalette.shellBorderStrong(for: colorScheme)).frame(height: 1) }
    }

    private func overviewMetric(_ label: String, value: Int?) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label.uppercased()).font(.system(size: 9, weight: .medium, design: .monospaced)).foregroundStyle(.secondary).lineLimit(1)
            Text(value?.formatted() ?? "—").font(.title3.weight(.semibold)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.8)
        }
        .padding(.horizontal, 14).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .overlay(alignment: .leading) { Rectangle().fill(ClaritasPalette.shellBorder(for: colorScheme)).frame(width: 1) }
        .accessibilityElement(children: .combine)
    }

    private func contextPanel(wide: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(showsBriefing ? "Daily briefing" : model.selectedIntelligenceEventID != nil ? "Event context" : model.selectedCountry.map(countryName) ?? "World overview")
                        .font(.title3.weight(.semibold)).lineLimit(1)
                    Text(showsBriefing ? "Global publication" : model.selectedIntelligenceEventID == nil && exploration == "transport" ? "Vessels, flights, ports & retained history" : "\(model.intelligenceOverview?.summary.event_count.formatted() ?? "…") developments · \(model.overviewScope.windowLabel)")
                        .font(.caption).foregroundStyle(.secondary).lineLimit(1)
                }
                Spacer(minLength: 4)
                if showsBriefing || model.selectedIntelligenceEventID != nil || profileCountry != nil {
                    Button {
                        model.selectedIntelligenceEventID = nil; profileCountry = nil; exploration = "developments"
                        if showsBriefing { showsBriefing = false; panelStop = 1; wideContext = false }
                    } label: { Image(systemName: "arrow.left").frame(width: 44, height: 44) }
                    .accessibilityLabel("Back to developments")
                }
                if model.selectedCountry != nil && !showsBriefing {
                    Button {
                        model.selectedCountry = nil; model.selectedIntelligenceEventID = nil; profileCountry = nil
                    } label: { Image(systemName: "globe").frame(width: 44, height: 44) }
                    .accessibilityLabel("Clear country focus")
                }
                if wide {
                    Button { withAnimation { wideContext.toggle() } } label: {
                        Image(systemName: wideContext ? "arrow.left.and.right.righttriangle.left.righttriangle.right.fill" : "arrow.left.and.right")
                            .frame(width: 44, height: 44)
                    }.accessibilityLabel(wideContext ? "Narrow context" : "Widen context")
                    Button { withAnimation { panelStop = panelStop == 0 ? 1 : 0 } } label: {
                        Image(systemName: "sidebar.right").frame(width: 44, height: 44)
                    }.accessibilityLabel(panelStop == 0 ? "Show context" : "Show more map")
                } else {
                    Button { withAnimation(.easeInOut(duration: 0.22)) { panelStop = panelStop == 0 ? 1 : 0 } } label: {
                        Image(systemName: panelStop == 0 ? "chevron.up" : "chevron.down").frame(width: 44, height: 44)
                    }.accessibilityLabel(panelStop == 0 ? "Show context" : "Show more map")
                }
            }
            .padding(.horizontal, 18).padding(.top, wide ? 12 : 28).padding(.bottom, 10)
            Divider()
            if panelStop != 0 && !showsBriefing && model.selectedIntelligenceEventID == nil {
                HStack(spacing: 0) {
                    ForEach(["developments", "transport"], id: \.self) { scope in
                        Button { exploration = scope; revealContext() } label: {
                            Text(scope == "developments" ? "Developments" : "Transport")
                                .font(.subheadline.weight(.medium)).lineLimit(1).minimumScaleFactor(0.85)
                                .foregroundStyle(exploration == scope ? ClaritasPalette.shellInk(for: colorScheme) : ClaritasPalette.shellMuted(for: colorScheme))
                                .frame(maxWidth: .infinity).frame(height: 44)
                                .background(ClaritasPalette.shellAccent(for: colorScheme).opacity(exploration == scope ? 0.08 : 0))
                                .overlay(alignment: .bottom) { Rectangle().fill(exploration == scope ? ClaritasPalette.shellAccent(for: colorScheme) : .clear).frame(height: 2) }
                        }.buttonStyle(.plain).accessibilityValue(exploration == scope ? "Selected" : "")
                    }
                }.frame(height: 44).fixedSize(horizontal: false, vertical: true)
                Divider()
                HStack(spacing:8) {
                    Image(systemName:"magnifyingglass").foregroundStyle(.secondary)
                    TextField("Search topics, events or places",text:$topicSearch)
                        .frame(minWidth: 0, maxWidth: .infinity).submitLabel(.search)
                        .onSubmit { applyTopicSearch() }
                    if !topicSearch.isEmpty || !model.overviewQuery.isEmpty {
                        Button { topicSearch = ""; model.overviewQuery = "" } label: { Image(systemName:"xmark.circle.fill").frame(width:36,height:40) }.accessibilityLabel("Clear topic search")
                    }
                    Button("Search") { applyTopicSearch() }.font(.caption).frame(minHeight:40)
                }.padding(.horizontal,14).padding(.vertical,6)
                Divider()
            }
            Group {
            if showsBriefing {
                DailyBriefingWorkspaceView(embedded: true, automaticallyRefresh: refreshesAutomatically)
            } else if model.selectedIntelligenceEventID != nil, let id = model.selectedIntelligenceEventID {
                IntelligenceWorkspaceView(contextualEventID:id,onDetailLoaded:{ detail in
                    guard detail.event.id == model.selectedIntelligenceEventID else { return }
                    eventCountries = Array(Set(([detail.event.primary_country_iso2]+detail.locations.filter{$0.confidence >= 0.5}.map(\.country_iso2)).compactMap{$0})).sorted()
                })
            } else if exploration == "transport" {
                ScopeTransportExplorer(country:model.selectedCountry,selection:$transportSelection,onMapChange:{transportMap = $0},onSelectVehicle:{mappedTransportEntity = $0},onSelectCountry:selectTransportCountry)
            } else {
                ScrollViewReader { reader in
                    ScrollView {
                        VStack(alignment: .leading, spacing: 16) {
                            Color.clear.frame(height: 0).id("context-top")
                            if let profileCountry {
                                CountryOverviewGlance(country: profileCountry)
                                DisclosureGroup("More country context", isExpanded: $countryContextExpanded) {
                                    if countryContextExpanded { CountryProfileView(selectedCountry: profileCountry) }
                                }
                            }
                            SignalMapInteractionKey()
                            IntelligenceOverviewPanel(automaticallyRefresh: false, embedded: true)
                            BriefingOverviewCard(briefing: model.dailyBriefing, onOpen: openBriefing)
                        }.padding(14)
                    }.refreshable { await model.refreshIntelligenceOverview(force: true) }
                    .onChange(of: profileCountry) { _ in reader.scrollTo("context-top", anchor: .top) }
                }
            }
            }
            .opacity(panelStop == 0 ? 0 : 1)
            .accessibilityHidden(panelStop == 0)
            .allowsHitTesting(panelStop != 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private func applyTopicSearch() {
        exploration = "developments"
        countryContextExpanded = false
        mappedTransportEntity = nil
        model.overviewQuery = String(topicSearch.trimmingCharacters(in:.whitespacesAndNewlines).prefix(200))
        revealContext()
    }
    private func openBriefing() {
        model.selectedIntelligenceEventID = nil; profileCountry = nil; exploration = "developments"
        withAnimation(.easeInOut(duration: 0.22)) {
            showsBriefing = true; panelStop = 2; wideContext = true
        }
    }
    private func revealContext() {
        if panelStop == 0 { withAnimation(.easeInOut(duration: 0.22)) { panelStop = 1 } }
    }
    private func selectTransportCountry(_ country:String) {
        guard country != model.selectedCountry else { revealContext(); return }
        keepsTransportScope = true
        mappedTransportEntity = nil
        transportMap = nil
        transportSelection = TransportVisualSelection()
        model.selectedCountry = country
        profileCountry = country
        revealContext()
    }
    private func selectCountry(_ country: String) {
        exploration = "developments"
        keepsTransportScope = false
        transportSelection = TransportVisualSelection()
        countryContextExpanded = false
        showsBriefing = false
        model.selectedIntelligenceEventID = nil
        model.selectedCountry = country
        profileCountry = country
        revealContext()
    }
    private func countryName(_ code: String) -> String { Locale.current.localizedString(forRegionCode: code) ?? code }
}

private struct CountryOverviewGlance: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.colorScheme) private var colorScheme
    let country: String

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let leadership = model.leadership.first(where: { $0.country.uppercased() == country.uppercased() }) {
                ForEach(leadership.roles) { role in
                    if let url = URL(string: role.source_url), ["https", "http"].contains(url.scheme ?? "") {
                        Link(destination: url) { tag(role.roleLabel, value: role.person_name) }
                            .accessibilityLabel("\(role.roleLabel): \(role.person_name), source \(leadership.source_name)")
                    } else { tag(role.roleLabel, value: role.person_name) }
                }
            }
            if let weather = model.weather.first(where: { $0.country.uppercased() == country.uppercased() }), let temperature = weather.temp_c {
                tag("Weather", value: "\(Int(temperature.rounded()))°C · \(weather.weather_desc ?? weather.weather_main ?? "")")
                    .accessibilityLabel("Weather at \(weather.location_name ?? country): \(Int(temperature.rounded())) degrees, \(weather.source_name ?? "Weather provider"), \(weather.observed_at)")
            }
        }
        .task(id: country) {
            // Publish independently: an unavailable weather provider must not hide leaders.
            async let leadership: Void = model.loadOptionalContext("leadership")
            async let weather: Void = model.loadOptionalContext("weather")
            _ = await (leadership, weather)
        }
    }

    private func tag(_ label: String, value: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(label).font(.caption2).foregroundStyle(.secondary)
            Text(value).font(.caption.weight(.semibold)).foregroundStyle(.primary)
        }
        .padding(.horizontal, 9).padding(.vertical, 7)
        .background(ClaritasPalette.shellSurface(for: colorScheme), in: RoundedRectangle(cornerRadius: 6))
        .overlay { RoundedRectangle(cornerRadius: 6).stroke(ClaritasPalette.shellBorderStrong(for: colorScheme), lineWidth: 1) }
        .accessibilityElement(children: .combine)
    }
}

private struct NativeSignalMap: View {
    @Environment(\.colorScheme) private var colorScheme
    let points: [CountryBubblePoint]
    let events: [IntelligenceEvent]
    let mode: SignalMapMode
    let mapRegion: SignalMapRegion
    let compactPresentation: Bool
    let selectedCountry: String?
    let comparisonCountry: String?
    let pinnedCountry: String?
    let featuredCountry: String?
    let transportEntities: [TransportEntity]
    let resetToken: Int
    let onSelectCountry: (String) -> Void
    let onSelectEvent: (IntelligenceEvent) -> Void
    var immersive = false
    var satelliteCaptures: [MapSatelliteCapture] = []
    var corridors: [TransportVisualCorridor] = []
    var onSelectTransportEntity: ((TransportEntity) -> Void)? = nil
    var transportPorts: [TransportPortActivity.Port] = []
    var onSelectPort: ((TransportPortActivity.Port) -> Void)? = nil
    var focusedTransportID: String? = nil
    var selectedPort: String = ""
    var overlayTrailingInset: CGFloat = 0

    var body: some View {
        InteractiveCountryBubbleMap(
            points: points,
            events: events,
            mode: mode,
            mapRegion: mapRegion,
            compactPresentation: compactPresentation,
            selectedCountry: selectedCountry,
            comparisonCountry: comparisonCountry,
            pinnedCountry: pinnedCountry,
            featuredCountry: featuredCountry,
            transportEntities: transportEntities,
            resetToken: resetToken,
            onSelectCountry: onSelectCountry,
            onSelectEvent: onSelectEvent,
            allowsSingleFingerPan: immersive,
            satelliteCaptures: satelliteCaptures,
            corridors: corridors,
            onSelectTransportEntity: onSelectTransportEntity,
            transportPorts:transportPorts,onSelectPort:onSelectPort,focusedTransportID:focusedTransportID,selectedPort:selectedPort,overlayTrailingInset:overlayTrailingInset
        )
        .overlay(alignment: .bottomLeading) {
            Text("Natural Earth · Claritas")
                .font(.system(size: 8, weight: .medium))
                .foregroundStyle(ClaritasPalette.shellMuted(for: colorScheme))
                .padding(.horizontal, 7)
                .padding(.vertical, 4)
                .background(ClaritasPalette.shellSurface(for: colorScheme), in: Capsule())
                .padding(8)
                .allowsHitTesting(false)
        }
        .overlay(alignment: .bottomTrailing) {
            SignalDensityLegend(mode: mode, points: points, events: events, compact: compactPresentation)
                .padding(8).padding(.trailing, overlayTrailingInset)
                .allowsHitTesting(false)
        }
        .overlay(alignment: .topLeading) {
            Text(immersive ? "Drag to explore · Pinch to zoom" : "Pinch to zoom · Two fingers to move")
                .font(.system(size: 9, weight: .medium))
                .foregroundStyle(ClaritasPalette.shellInk(for: colorScheme).opacity(0.85))
                .padding(.horizontal, 8).padding(.vertical, 5)
                .background(ClaritasPalette.shellSurface(for: colorScheme).opacity(0.88), in: Capsule())
                .padding(8).allowsHitTesting(false)
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Interactive global event map")
    }
}

private struct SignalMapInteractionKey: View {
    var mode: SignalMapMode = .signals
    var overviewOnly = true
    @EnvironmentObject private var model: AppModel
    @State private var expanded = false
    private var mappedStory: IntelligenceEvent? {
        guard overviewOnly else { return nil }
        return model.intelligenceOverview?.mappedEvents.filter {
            $0.latitude != nil && $0.longitude != nil && !["country", "country_centroid", "admin", "admin1", "administrative_area"].contains($0.location_type ?? "")
        }.max { ($0.priority_score ?? $0.relevance_score) < ($1.priority_score ?? $1.relevance_score) }
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            DisclosureGroup(isExpanded: $expanded) {
            Text("Map images: satellite captures from the past 7 days first, then reporting photos. Zoom to reveal more.")
                .font(.caption2).foregroundStyle(.secondary)
            if overviewOnly, model.intelligenceOverview?.filters.bucket == model.overviewBucket,
               let country = model.intelligenceOverview?.countries?.max(by: { ($0.attention_score ?? 0) < ($1.attention_score ?? 0) }) {
                Text("Highest signal relevance: \(Locale.current.localizedString(forRegionCode: country.country_iso2) ?? country.country_iso2) · \(country.high_priority_count) high-priority updates")
                    .font(.caption2).foregroundStyle(.secondary)
            }
            if let event = mappedStory {
                Button { model.selectIntelligenceEvent(event) } label: {
                    Label("On the map: \(event.title)", systemImage: "mappin.and.ellipse").lineLimit(1)
                        .font(.caption2).frame(minHeight: 44, alignment: .leading)
                }.buttonStyle(.plain).accessibilityLabel("Open mapped development: \(event.title)")
            }
                Text((overviewOnly ? "Country colours show signal relevance: importance, high-priority share and unusual increases. This is not a danger rating. " : "Country shading shows \(mode.legend.lowercased()). ") + "Tap a country for its profile. Event pins mark mapped locations; tap a pin to open the story. Red/orange event pins have critical/high reported severity, beige medium and grey low. A number groups nearby events. A beige ring or photo indicates imagery linked to that event. Reports with only a country still contribute to overview country shading.")
                    .font(.caption2).foregroundStyle(.secondary)
            } label: {
                HStack(spacing: 8) {
                    Circle().fill(Color(hex: "#E98D53")).frame(width: 7, height: 7)
                    Text("Located event")
                    Circle().stroke(Color(hex: "#b5afa6"), style: StrokeStyle(lineWidth: 1.5, dash: [2, 1])).frame(width: 10, height: 10)
                    Text("Image · Map key")
                }.font(.caption2).foregroundStyle(.secondary)
            }
        }
    }
}

private struct SignalDensityLegend: View {
    @Environment(\.colorScheme) private var colorScheme
    let mode: SignalMapMode
    let points: [CountryBubblePoint]
    var events: [IntelligenceEvent] = []
    var compact = false

    private var values: [Double] { points.map(\.colorValue) }
    private var lower: Double { mode == .signals || mode == .transport ? 0 : (values.min() ?? 0) }
    private var isOverview: Bool { points.first?.id.hasPrefix("overview-") == true }
    private var isScopedLinks: Bool { points.first?.id.hasPrefix("scope-link-") == true }
    private var upper: Double { isScopedLinks ? points.map(\.magnitude).max() ?? 1 : mode == .signals ? 100 : (values.max() ?? 1) }

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack {
                Text(isScopedLinks ? "LINKED DEVELOPMENTS" : mode == .transport ? "TRANSPORT COUNTRY LINKS" : isOverview ? "SIGNAL RELEVANCE" : mode.legend.uppercased())
                    .font(.system(size: 8, weight: .bold)).tracking(0.8)
                if compact {
                    Spacer(minLength: 2)
                    Text("\(format(lower))–\(format(upper))").font(.system(size: 8).monospacedDigit())
                }
            }
            LinearGradient(
                colors: legendColors,
                startPoint: .leading,
                endPoint: .trailing
            )
            .frame(width: compact ? 150 : 124, height: 5)
            .clipShape(Capsule())
            if !compact {
                HStack {
                    Text(format(lower))
                    Spacer()
                    Text(format(upper))
                }.font(.system(size: 9).monospacedDigit())
            }
            if isOverview {
                Text(compact ? "Country: importance + change" : "Importance + unusual changes\nTap country for profile")
                    .font(.system(size: compact ? 8 : 10)).lineSpacing(compact ? 0 : 2)
            }
            if mode == .transport {
                Text("Warmer = more linked activity").font(.system(size:8))
                HStack(spacing:5) { Label("Vessels",systemImage:"ferry").foregroundStyle(ClaritasPalette.orange); Label("Aircraft",systemImage:"airplane").foregroundStyle(ClaritasPalette.dataBlue(for:colorScheme)) }.font(.system(size:8))
                Label("Ports · partial tracking",systemImage:"anchor").font(.system(size:8))
            }
            if isScopedLinks { Text("Warmer = more location-linked reports\nNot an impact rating").font(.system(size:8)) }
            if !events.isEmpty && !compact {
                Divider().overlay(ClaritasPalette.shellBorderStrong(for: colorScheme))
                Text("EVENTS · TAP FOR STORY").font(.system(size: 9, weight: .bold))
                let kinds = SignalMapEventKind.allCases.filter { kind in events.contains { SignalMapEventKind(eventType: $0.event_type) == kind } }
                LazyVGrid(columns: [GridItem(.flexible(), alignment: .leading), GridItem(.flexible(), alignment: .leading)], alignment: .leading, spacing: 4) {
                    ForEach(kinds, id: \.rawValue) { kind in Label(kind.label, systemImage: kind.symbol).font(.system(size: 10)) }
                }
                Text("Colour = reported severity\nGrey low · beige medium\nOrange high · red critical\nRing = image · number = group")
                    .font(.system(size: 9)).lineSpacing(2)
            }
        }
        .foregroundStyle(ClaritasPalette.shellInk(for: colorScheme))
        .padding(.horizontal, 7)
        .padding(.vertical, 5)
        .frame(width: events.isEmpty ? 140 : compact ? 164 : 200)
        .background(ClaritasPalette.shellSurface(for: colorScheme), in: RoundedRectangle(cornerRadius: 7))
    }

    private var legendColors: [Color] {
        if mode == .weather {
            return [Color(hex: "#87827c"), Color(hex: "#D3BE7E"), Color(hex: "#BD4136")]
        }
        return colorScheme == .dark ? [Color(hex: "#23394F"), Color(hex: "#52718F"), Color(hex: "#D57E46")] : [Color(hex: "#E8EDF2"), Color(hex: "#A6B9CB"), Color(hex: "#B65227")]
    }

    private func format(_ value: Double) -> String {
        if mode == .signals && !isOverview && !isScopedLinks { return "\(Int(value))/100" }
        if mode == .weather { return "\(Int(value))°" }
        return value >= 1_000
            ? String(format: "%.1fk", value / 1_000)
            : String(format: "%.0f", value)
    }
}

struct NaturalEarthCountryBoundary {
    let iso: String
    let polygons: [MKPolygon]
    let projectedRings: [[(x: Double, y: Double)]]
}

final class NaturalEarthCountryBoundaries {
    static let shared = NaturalEarthCountryBoundaries()
    let boundaries: [NaturalEarthCountryBoundary]

    private init() {
        guard let url = Bundle.main.url(forResource: "WorldCountries", withExtension: "geojson"),
              let data = try? Data(contentsOf: url),
              let collection = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let features = collection["features"] as? [[String: Any]] else {
            boundaries = []; return
        }
        boundaries = features.compactMap { feature in
            guard let properties = feature["properties"] as? [String: Any],
                  let iso = (properties["iso2"] as? String)?.uppercased(), !iso.isEmpty,
                  let geometry = feature["geometry"] as? [String: Any] else { return nil }
            let polygonRings: [[[[Double]]]]
            if geometry["type"] as? String == "Polygon" {
                polygonRings = [geometry["coordinates"] as? [[[Double]]] ?? []]
            } else {
                polygonRings = geometry["coordinates"] as? [[[[Double]]]] ?? []
            }
            // Keep the resource's exact +180/-180 split instead of normalising
            // longitude through another map engine. Projection is cached once.
            let projected = polygonRings.flatMap { $0 }.compactMap { ring -> [(x: Double, y: Double)]? in
                let values = ring.compactMap { coordinate -> (x: Double, y: Double)? in
                    guard coordinate.count >= 2, coordinate[0].isFinite, coordinate[1].isFinite else { return nil }
                    return SignalMapProjection.raw(latitude: coordinate[1], longitude: coordinate[0])
                }
                return values.count >= 3 ? values : nil
            }
            guard !projected.isEmpty else { return nil }
            let polygons = polygonRings.compactMap { rings -> MKPolygon? in
                let parts = rings.compactMap { ring -> MKPolygon? in
                    var coordinates = ring.filter { $0.count >= 2 }.map { CLLocationCoordinate2D(latitude: $0[1], longitude: $0[0]) }
                    guard coordinates.count >= 3 else { return nil }
                    return MKPolygon(coordinates: &coordinates, count: coordinates.count)
                }
                guard let outer = parts.first else { return nil }
                var coordinates = (0..<outer.pointCount).map { outer.points()[$0].coordinate }
                return MKPolygon(coordinates: &coordinates, count: coordinates.count, interiorPolygons: Array(parts.dropFirst()))
            }
            return NaturalEarthCountryBoundary(iso: iso, polygons: polygons, projectedRings: projected)
        }
    }
}

private enum SignalDensityColorScale {
    static func color(
        for point: CountryBubblePoint,
        mode: SignalMapMode,
        points: [CountryBubblePoint],
        dark: Bool
    ) -> UIColor {
        let values = points.map(\.colorValue)
        let minimum = mode == .signals ? 0 : (values.min() ?? 0)
        let maximum = mode == .signals ? 100 : (values.max() ?? 1)
        let ratio = mode == .transport ? CountryLinkHeatScale.intensity(value:point.colorValue,maximum:maximum) : min(1, max(0, (point.colorValue - minimum) / max(0.0001, maximum - minimum)))

        if mode == .weather {
            let cold = dark ? (142.0, 166.0, 187.0) : (82.0, 113.0, 143.0)
            let mild = dark ? (211.0, 190.0, 126.0) : (190.0, 168.0, 105.0)
            let hot = dark ? (189.0, 65.0, 54.0) : (166.0, 54.0, 45.0)
            return ratio < 0.5
                ? interpolate(cold, mild, ratio * 2)
                : interpolate(mild, hot, (ratio - 0.5) * 2)
        }

        let low = dark ? (35.0, 57.0, 79.0) : (232.0, 237.0, 242.0)
        let middle = dark ? (82.0, 113.0, 143.0) : (166.0, 185.0, 203.0)
        let high = dark ? (213.0, 126.0, 70.0) : (182.0, 82.0, 39.0)
        return ratio < 0.55
            ? interpolate(low, middle, ratio / 0.55)
            : interpolate(middle, high, (ratio - 0.55) / 0.45)
    }

    private static func interpolate(
        _ from: (Double, Double, Double),
        _ to: (Double, Double, Double),
        _ ratio: Double
    ) -> UIColor {
        let bounded = min(1, max(0, ratio))
        return UIColor(
            red: (from.0 + (to.0 - from.0) * bounded) / 255,
            green: (from.1 + (to.1 - from.1) * bounded) / 255,
            blue: (from.2 + (to.2 - from.2) * bounded) / 255,
            alpha: 1
        )
    }
}

// Offline, branded map: bundled country geometry, full-window density and
// event overlays. No basemap tiles or network request is needed to draw it.
/// Two-finger gestures belong to the map; one finger continues scrolling the page.
private struct SignalMapTouchSurface: UIViewRepresentable {
    var allowsSingleFingerPan = false
    let onTap: (CGPoint) -> Void
    let onPan: (CGPoint) -> Void
    let onPinch: (CGFloat, CGPoint) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(parent: self) }
    func makeUIView(context: Context) -> UIView {
        let view = UIView()
        view.backgroundColor = .clear
        let tap = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.tap(_:)))
        let pan = UIPanGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.pan(_:)))
        pan.minimumNumberOfTouches = allowsSingleFingerPan ? 1 : 2
        let pinch = UIPinchGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.pinch(_:)))
        for gesture in [tap, pan, pinch] {
            gesture.delegate = context.coordinator
            view.addGestureRecognizer(gesture)
        }
        return view
    }
    func updateUIView(_ view: UIView, context: Context) {
        context.coordinator.parent = self
        view.gestureRecognizers?.compactMap { $0 as? UIPanGestureRecognizer }.forEach {
            $0.minimumNumberOfTouches = allowsSingleFingerPan ? 1 : 2
        }
    }

    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        var parent: SignalMapTouchSurface
        init(parent: SignalMapTouchSurface) { self.parent = parent }
        @objc func tap(_ gesture: UITapGestureRecognizer) { parent.onTap(gesture.location(in: gesture.view)) }
        @objc func pan(_ gesture: UIPanGestureRecognizer) {
            guard gesture.state == .changed else { return }
            parent.onPan(gesture.translation(in: gesture.view)); gesture.setTranslation(.zero, in: gesture.view)
        }
        @objc func pinch(_ gesture: UIPinchGestureRecognizer) {
            guard gesture.state == .changed else { return }
            parent.onPinch(gesture.scale, gesture.location(in: gesture.view)); gesture.scale = 1
        }
        func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
            gesture.view === other.view && (gesture is UIPinchGestureRecognizer || other is UIPinchGestureRecognizer)
        }
    }
}

private struct InteractiveCountryBubbleMap: View {
    @Environment(\.colorScheme) private var colorScheme
    let points: [CountryBubblePoint]
    let events: [IntelligenceEvent]
    let mode: SignalMapMode
    let mapRegion: SignalMapRegion
    let compactPresentation: Bool
    let selectedCountry: String?
    let comparisonCountry: String?
    let pinnedCountry: String?
    let featuredCountry: String?
    let transportEntities: [TransportEntity]
    let resetToken: Int
    let onSelectCountry: (String) -> Void
    let onSelectEvent: (IntelligenceEvent) -> Void
    var allowsSingleFingerPan = false
    var satelliteCaptures: [MapSatelliteCapture] = []
    @State private var satellitePreview: MapSatelliteCapture?
    var corridors: [TransportVisualCorridor] = []
    var onSelectTransportEntity: ((TransportEntity) -> Void)? = nil
    var transportPorts: [TransportPortActivity.Port] = []
    var onSelectPort: ((TransportPortActivity.Port) -> Void)? = nil
    var focusedTransportID: String? = nil
    var selectedPort: String = ""
    var overlayTrailingInset: CGFloat = 0

    @State private var expandedGroup: SignalMapPinGroup?
    @State private var imagePreview: IntelligenceEvent?
    @State private var userAdjustedViewport = false
    @State private var committedScale: CGFloat = 1
    @State private var committedOffset: CGSize = .zero
    @State private var previousViewportSize: CGSize?

    var body: some View {
        GeometryReader { proxy in
            ZStack(alignment: .topTrailing) {
                ZStack {
                    LinearGradient(
                        colors: [
                            ClaritasPalette.mapBackground(for: colorScheme),
                            ClaritasPalette.mapBackground(for: colorScheme),
                            ClaritasPalette.mapBackground(for: colorScheme)
                        ],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    )

                    Canvas { context, size in
                        drawGrid(context: context, size: size)
                        drawLand(context: context, size: size)
                        for route in corridors {
                            if let from = CountryCentroidLookup.coordinate(for: route.origin), let to = CountryCentroidLookup.coordinate(for: route.destination) {
                                let a = project(from, size: size), b = project(to, size: size)
                                var line = Path(); line.move(to: a); line.addQuadCurve(to: b, control: CGPoint(x:(a.x+b.x)/2,y:min(a.y,b.y)-40))
                                context.stroke(line, with: .color((route.mode == "aviation" ? ClaritasPalette.dataBlue(for:colorScheme) : ClaritasPalette.orange).opacity(0.55)), style:StrokeStyle(lineWidth:1.3,dash:route.proxy ? [4,4] : []))
                            }
                        }
                        drawTransport(context:context,size:size)
                    }.allowsHitTesting(false)
                    SignalMapTouchSurface(allowsSingleFingerPan: allowsSingleFingerPan, onTap: { location in
                        if let entity = nearestVehicle(to:location,size:proxy.size) { onSelectTransportEntity?(entity) }
                        else if let port = transportPorts.min(by:{ distance(location,project(CLLocationCoordinate2D(latitude:$0.latitude,longitude:$0.longitude),size:proxy.size)) < distance(location,project(CLLocationCoordinate2D(latitude:$1.latitude,longitude:$1.longitude),size:proxy.size)) }), distance(location,project(CLLocationCoordinate2D(latitude:port.latitude,longitude:port.longitude),size:proxy.size)) < 16 { onSelectPort?(port) }
                        else if let country = country(at: location, size: proxy.size) { onSelectCountry(country) }
                    }, onPan: { delta in
                        userAdjustedViewport = true
                        committedOffset.width += delta.x; committedOffset.height += delta.y
                    }, onPinch: { factor, anchor in
                        userAdjustedViewport = true
                        let next = min(10, max(1, committedScale * factor))
                        let ratio = next / committedScale
                        let x = anchor.x - proxy.size.width / 2, y = anchor.y - proxy.size.height / 2
                        committedOffset = CGSize(width: x + (committedOffset.width - x) * ratio, height: y + (committedOffset.height - y) * ratio)
                        committedScale = next
                    })

                    ForEach(mode == .transport || points.first?.id.hasPrefix("event-link-") == true || points.first?.id.hasPrefix("scope-link-") == true ? [] : labelledCountries(size: proxy.size)) { point in
                        bubbleView(for: point)
                            .position(x: project(point.coordinate, size: proxy.size).x, y: project(point.coordinate, size: proxy.size).y - 24)
                    }

                    ForEach(visibleSatelliteCaptures(size: proxy.size)) { capture in
                        Button { satellitePreview = capture } label: {
                            VStack(spacing: 3) {
                                AuthenticatedEarthImage(path: capture.preview_url, compact: true)
                                    .frame(width: 82, height: 56).clipped().cornerRadius(6)
                                Text("Satellite · \(capture.captured_at.formatted(date: .abbreviated, time: .omitted))")
                                    .font(.system(size: 9, weight: .semibold))
                            }.padding(4).background(ClaritasPalette.shellSurface(for: colorScheme), in: RoundedRectangle(cornerRadius: 8))
                        }.buttonStyle(.plain)
                        .accessibilityLabel("Satellite capture at \(capture.location_name), \(capture.captured_at.formatted())")
                        .position(x: project(CLLocationCoordinate2D(latitude: capture.latitude, longitude: capture.longitude), size: proxy.size).x,
                                  y: project(CLLocationCoordinate2D(latitude: capture.latitude, longitude: capture.longitude), size: proxy.size).y - 40)
                    }

                    let labels = labelledPinIDs(size: proxy.size)
                    ForEach(pinGroups(size: proxy.size)) { group in
                        pinGroupView(group, size: proxy.size)
                            .overlay(alignment: .top) {
                                if labels.contains(group.id), !group.hasImagery {
                                    Text(pinLabel(group)).font(.system(size: 10, weight: .medium))
                                        .foregroundStyle(ClaritasPalette.shellInk(for: colorScheme)).shadow(color: colorScheme == .dark ? .black : .white, radius: 2)
                                        .fixedSize().offset(y: -12).allowsHitTesting(false)
                                }
                            }
                            .position(x: group.x, y: group.y)
                    }

                }
                .contentShape(Rectangle())

                viewportControls.padding(.trailing, overlayTrailingInset)
                if points.isEmpty && events.isEmpty && satelliteCaptures.isEmpty && transportEntities.isEmpty && mode != .transport {
                    Text("No mapped \(mapRegion.label.lowercased()) data for this layer.")
                        .font(.footnote)
                        .foregroundStyle(ClaritasPalette.shellInk(for: colorScheme))
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(ClaritasPalette.shellSurface(for: colorScheme).opacity(0.94), in: Capsule())
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            .clipped()
            .onAppear { previousViewportSize = proxy.size; resetViewport(); focus(on: automaticFocusCountry, size: proxy.size) }
            .onChange(of: proxy.size) { next in
                if let previous = previousViewportSize {
                    let camera = projection.resizedViewport(width: Double(previous.width), height: Double(previous.height),
                        newWidth: Double(next.width), newHeight: Double(next.height), zoom: Double(committedScale),
                        offsetX: Double(committedOffset.width), offsetY: Double(committedOffset.height))
                    committedScale = CGFloat(camera.zoom)
                    committedOffset = CGSize(width: camera.offsetX, height: camera.offsetY)
                }
                previousViewportSize = next
            }
            .onChange(of:focusedTransportID) { id in
                if let entity = transportEntities.first(where:{$0.id == id}), let latitude = entity.latitude, let longitude = entity.longitude { focusCoordinate(CLLocationCoordinate2D(latitude:latitude,longitude:longitude),size:proxy.size) }
            }
            .onChange(of:selectedPort) { name in
                if let port = transportPorts.first(where:{$0.name == name}) { focusCoordinate(CLLocationCoordinate2D(latitude:port.latitude,longitude:port.longitude),size:proxy.size) }
            }
            .onChange(of: mode) { next in if next == .transport { resetViewport() } }
            .onChange(of: mapRegion) { _ in resetViewport(); focus(on: automaticFocusCountry, size: proxy.size) }
            .onChange(of: resetToken) { _ in resetViewport(); focus(on: automaticFocusCountry, size: proxy.size) }
            .onChange(of: selectedCountry) { next in
                resetViewport(); if mode != .transport { focus(on: next ?? (points.first?.id.hasPrefix("overview-") == true ? nil : featuredCountry), size: proxy.size) }
            }
            .onChange(of: featuredCountry) { next in
                if selectedCountry == nil && points.first?.id.hasPrefix("overview-") != true && !userAdjustedViewport { resetViewport(); focus(on: next, size: proxy.size) }
            }
            .sheet(item: $expandedGroup) { group in
                NavigationStack {
                    List {
                        Button("Zoom to these developments") { zoom(to: group, size: proxy.size); expandedGroup = nil }
                        ForEach(events.filter { group.eventIDs.contains($0.id) }) { event in
                            Button {
                                expandedGroup = nil; onSelectEvent(event)
                            } label: {
                                VStack(alignment: .leading, spacing: 5) {
                                    Text(event.title).font(.subheadline.weight(.semibold)).foregroundStyle(.primary)
                                    Text("\(event.originLabel) · \(event.last_activity_time.formatted(date: .abbreviated, time: .shortened))")
                                        .font(.caption).foregroundStyle(.secondary)
                                }.padding(.vertical, 4)
                            }
                        }
                    }
                    .navigationTitle("\(group.eventIDs.count) nearby developments")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { expandedGroup = nil } } }
                }.presentationDetents([.medium, .large])
            }
            .sheet(item: $satellitePreview) { capture in
                NavigationStack {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 12) {
                            Text(capture.location_name).font(.headline)
                            Text("Captured \(capture.captured_at.formatted()) · \(capture.attribution)").font(.caption)
                            AuthenticatedEarthImage(path: capture.preview_url, contentMode: .fit).frame(height: 340)
                        }.padding()
                    }.toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { satellitePreview = nil } } }
                }
            }
            .sheet(item:$imagePreview) { event in
                NavigationStack {
                    ScrollView {
                        VStack(alignment:.leading,spacing:14) {
                            if let image = event.imagery {
                                AuthenticatedEarthImage(path:image.preview_url,compact:false,contentMode:.fit).frame(height:300).clipped()
                                Text(event.location_name ?? event.primary_country_iso2 ?? "Event location").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                                Text(event.title).font(.headline)
                                if let captured = image.captured_at { Text("Image time · \(captured.formatted(date:.abbreviated,time:.shortened))").font(.caption).foregroundStyle(.secondary) }
                                else { Text("Report updated · \(event.last_activity_time.formatted(date:.abbreviated,time:.shortened))").font(.caption).foregroundStyle(.secondary) }
                                Text(image.attribution).font(.caption2).foregroundStyle(.secondary)
                                Button { imagePreview = nil; onSelectEvent(event) } label: { Label("Open event & imagery",systemImage:"arrow.up.right").frame(maxWidth:.infinity,minHeight:44) }.buttonStyle(.bordered)
                            }
                        }.padding(18)
                    }.navigationTitle("Map image").navigationBarTitleDisplayMode(.inline)
                        .toolbar { ToolbarItem(placement:.confirmationAction) { Button("Done") { imagePreview = nil } } }
                }.presentationDetents([.medium,.large])
            }
        }
    }

    private var automaticFocusCountry: String? { mode == .transport ? nil : selectedCountry ?? (points.first?.id.hasPrefix("overview-") == true ? nil : featuredCountry) }

    private func bubbleView(for point: CountryBubblePoint) -> some View {
        Button(action: { onSelectCountry(point.iso) }) {
            HStack(spacing: 4) {
                Text(flag(point.iso))
                Text(Locale.current.localizedString(forRegionCode: point.iso) ?? point.iso)
                    .lineLimit(1)
                if !compactPresentation {
                    Text(point.valueLabel)
                        .lineLimit(1).foregroundStyle(.secondary)
                }
            }
            .font(.system(size: compactPresentation ? 11 : 12, weight: .semibold))
            .padding(.horizontal, 8).padding(.vertical, 6)
            .foregroundStyle(ClaritasPalette.shellInk(for: colorScheme))
            .background(ClaritasPalette.shellSurface(for: colorScheme).opacity(0.94), in: Capsule())
            .overlay(Capsule().stroke(ClaritasPalette.shellAccent(for: colorScheme).opacity(0.7), lineWidth: 1))
            .frame(maxWidth: compactPresentation ? 145 : 210, minHeight: ClaritasLayout.minimumTouchTarget)
        }.buttonStyle(.plain)
        .accessibilityLabel("\(Locale.current.localizedString(forRegionCode: point.iso) ?? point.iso), \(point.detail)")
        .accessibilityHint("Open country profile")
    }

    private func flag(_ iso: String) -> String {
        String(String.UnicodeScalarView(iso.uppercased().unicodeScalars.compactMap { UnicodeScalar(127397 + $0.value) }))
    }

    private var regionallyRankedEvents: [IntelligenceEvent] {
        let sorted = events.sorted { ($0.priority_score ?? $0.relevance_score) > ($1.priority_score ?? $1.relevance_score) }
        var regions = Set<String>()
        let leaders = sorted.filter { regions.insert($0.map_region ?? "Other").inserted }
        let ids = Set(leaders.map(\.id))
        return leaders + sorted.filter { !ids.contains($0.id) }
    }

    private func visibleSatelliteCaptures(size: CGSize) -> [MapSatelliteCapture] {
        var visible: [MapSatelliteCapture] = [], occupied: [CGPoint] = []
        let sorted = satelliteCaptures.sorted(by: { $0.captured_at > $1.captured_at })
        var regions = Set<String>()
        let leaders = sorted.filter { regions.insert($0.map_region).inserted }
        let ids = Set(leaders.map(\.id))
        for capture in leaders + sorted.filter({ !ids.contains($0.id) }) {
            let point = project(CLLocationCoordinate2D(latitude: capture.latitude, longitude: capture.longitude), size: size)
            guard point.x > 45, point.x < size.width - 45, point.y > 80, point.y < size.height - 20,
                  !occupied.contains(where: { abs($0.x - point.x) < 96 && abs($0.y - point.y) < 90 }) else { continue }
            visible.append(capture); occupied.append(point)
            if visible.count >= (committedScale >= 2 ? 18 : 8) { break }
        }
        return visible
    }

    private func pinGroups(size: CGSize) -> [SignalMapPinGroup] {
        SignalMapPinGroup.groups(regionallyRankedEvents.prefix(200).compactMap { event in
            guard let coordinate = event.overviewMapCoordinate,
                  contains(latitude: coordinate.latitude, longitude: coordinate.longitude) else { return nil }
            let pixel = project(coordinate, size: size)
            guard pixel.x >= 18, pixel.x <= size.width - 18, pixel.y >= 18, pixel.y <= size.height - 18 else { return nil }
            return SignalMapPinGroup(id: event.id, eventIDs: [event.id], x: pixel.x, y: pixel.y, hasImagery: event.earth_observation_available || event.imagery != nil)
        })
    }

    private func pinLabel(_ group: SignalMapPinGroup) -> String {
        if let event = regionallyRankedEvents.first(where: { group.eventIDs.contains($0.id) }) {
            return String((event.isCountryReportingPin ? "Country reporting · \(event.primary_country_iso2 ?? "")" : event.title).prefix(38)) + (group.eventIDs.count > 1 ? " · \(group.eventIDs.count)" : "")
        }
        return "\(group.eventIDs.count) events"
    }

    private func labelledPinIDs(size: CGSize) -> Set<String> {
        let groups = pinGroups(size: size)
        let preferred = groups
        var accepted = Set<String>(), boxes: [CGRect] = []
        let reserved = [CGRect(x: size.width - 220, y: size.height - 240, width: 220, height: 240),
                        CGRect(x: size.width - 64, y: 0, width: 64, height: 152)]
            + labelledCountries(size: size).map { country -> CGRect in
                let pixel = project(country.coordinate, size: size)
                return CGRect(x: pixel.x - 100, y: pixel.y - 46, width: 200, height: 44)
            }
        for group in preferred where !group.hasImagery {
            let width = CGFloat(min(160, pinLabel(group).count * 6))
            let box = CGRect(x: CGFloat(group.x) - width / 2, y: CGFloat(group.y) - 34, width: width, height: 18)
            guard box.minX > 8, box.maxX < size.width - 8, box.minY > 8, box.maxY < size.height - 8,
                  !reserved.contains(where: { $0.intersects(box) }), !boxes.contains(where: { $0.intersects(box.insetBy(dx: -5, dy: -3)) }) else { continue }
            accepted.insert(group.id); boxes.append(box)
            if accepted.count >= (compactPresentation ? 6 : min(20, 8 + Int(committedScale) * 2)) { break }
        }
        return accepted
    }

    private func zoom(to group: SignalMapPinGroup, size: CGSize) {
        userAdjustedViewport = true
        let old = committedScale, next = min(10, old * 1.8)
        withAnimation(.easeInOut(duration: 0.25)) {
            committedOffset = CGSize(width: (committedOffset.width - (group.x - size.width / 2)) * next / old,
                                     height: (committedOffset.height - (group.y - size.height / 2)) * next / old)
            committedScale = next
        }
    }

    private func labelledCountries(size: CGSize) -> [CountryBubblePoint] {
        var visible: [CountryBubblePoint] = []
        let preferred = points.sorted {
            let a = $0.iso == selectedCountry ? 0 : $0.iso == featuredCountry ? 1 : $0.iso == pinnedCountry ? 2 : 3
            let b = $1.iso == selectedCountry ? 0 : $1.iso == featuredCountry ? 1 : $1.iso == pinnedCountry ? 2 : 3
            return a == b ? $0.rank < $1.rank : a < b
        }
        for point in preferred {
            let pixel = project(point.coordinate, size: size)
            let halfWidth: CGFloat = compactPresentation ? 73 : 105
            guard pixel.x > halfWidth + 8, pixel.x < size.width - halfWidth - 8, pixel.y > 52, pixel.y < size.height - 24 else { continue }
            let labelBox = CGRect(x: pixel.x - halfWidth, y: pixel.y - 46, width: halfWidth * 2, height: 44)
            let legendBox = CGRect(x: size.width - 220, y: size.height - 220, width: 220, height: 220)
            let controlsBox = CGRect(x: size.width - 64, y: 0, width: 64, height: 152)
            guard !labelBox.intersects(legendBox), !labelBox.intersects(controlsBox) else { continue }
            if visible.allSatisfy({
                let other = project($0.coordinate, size: size)
                return abs(other.y - pixel.y) > 34 || abs(other.x - pixel.x) > (compactPresentation ? 130 : 180)
            }) { visible.append(point) }
            if visible.count >= (compactPresentation ? 3 : 6) { break }
        }
        return visible
    }

    private func pinGroupView(_ group: SignalMapPinGroup, size: CGSize) -> some View {
        Button {
            if group.eventIDs.count == 1, let event = events.first(where: { $0.id == group.id }) { onSelectEvent(event) }
            else { expandedGroup = group }
        } label: {
            ZStack {
                if group.hasImagery { Circle().stroke(ClaritasPalette.shellAccentSecondary(for: colorScheme), style: StrokeStyle(lineWidth: 2, dash: [3, 2])).frame(width: 32, height: 32) }
                let kinds = Set(events.filter { group.eventIDs.contains($0.id) }.map { SignalMapEventKind(eventType: $0.event_type) })
                Image(systemName: kinds.count == 1 ? kinds.first!.symbol : "square.stack")
                    .font(.system(size: 16, weight: .regular)).symbolRenderingMode(.monochrome)
                    .foregroundStyle(pinColor(group)).shadow(color: colorScheme == .dark ? .black : .white, radius: 1.2)
                if group.eventIDs.count > 1 {
                    Text("\(group.eventIDs.count)").font(.system(size: 9, weight: .semibold)).foregroundStyle(ClaritasPalette.shellInk(for: colorScheme))
                        .padding(.horizontal, 3).padding(.vertical, 1).background(ClaritasPalette.shellSurface(for: colorScheme), in: RoundedRectangle(cornerRadius: 2))
                        .offset(x: 12, y: 10)
                }
            }.frame(width: 44, height: 44).contentShape(Circle())
        }.buttonStyle(.plain)
                .overlay(alignment: .bottom) {
                    if let event = regionallyRankedEvents.first(where: { group.eventIDs.contains($0.id) && $0.imagery != nil }), let image = event.imagery,
                       !visibleSatelliteCaptures(size: size).contains(where: { capture in
                           let point = project(CLLocationCoordinate2D(latitude: capture.latitude, longitude: capture.longitude), size: size)
                           return abs(point.x - group.x) < 96 && abs(point.y - group.y) < 90
                       }) {
                        let width = min(compactPresentation ? 116.0 : 148.0,52.0+Double(max(0,committedScale-1))*18.0)
                        Button { imagePreview = event } label: {
                            VStack(spacing: 3) {
                                AuthenticatedEarthImage(path: image.preview_url, compact: true).frame(width:width,height:width*0.68).clipped().cornerRadius(5)
                                Text(event.isCountryReportingPin ? "Country reporting · \(event.primary_country_iso2 ?? "")" : (event.location_name ?? event.primary_country_iso2 ?? "Event location")).font(.system(size: 8, weight: .semibold)).lineLimit(1)
                            }.frame(width:width+8).padding(3).background(ClaritasPalette.shellSurface(for: colorScheme), in: RoundedRectangle(cornerRadius: 7))
                        }.buttonStyle(.plain).offset(y: -36)
                        .accessibilityLabel("\(event.isCountryReportingPin ? "Country reporting image" : "Image at \(event.location_name ?? "event location")"), updated \(event.last_activity_time.formatted()): \(event.title)")
                    }
                }
        .accessibilityLabel(group.eventIDs.count > 1 ? "\(group.eventIDs.count) nearby developments\(group.hasImagery ? ", images available" : "")" : events.first(where: { $0.id == group.id })?.title ?? "Development")
        .accessibilityHint(group.eventIDs.count > 1 ? "Open list of nearby developments" : "Open event context")
    }

    private func pinColor(_ group: SignalMapPinGroup) -> Color {
        let severities = events.filter { group.eventIDs.contains($0.id) }.map(\.severity)
        if severities.contains(.critical) { return ClaritasPalette.eventSeverity(.critical, for: colorScheme) }
        if severities.contains(.high) { return ClaritasPalette.eventSeverity(.high, for: colorScheme) }
        if severities.contains(.medium) { return ClaritasPalette.eventSeverity(.medium, for: colorScheme) }
        return ClaritasPalette.eventSeverity(.low, for: colorScheme)
    }

    private var viewportControls: some View {
        VStack(spacing: 0) {
            viewportButton(icon: "plus", label: "Zoom in") {
                withAnimation(.easeInOut(duration: 0.2)) {
                    userAdjustedViewport = true
                    committedScale = min(10, committedScale * 1.35)
                }
            }
            Divider().frame(width: 28).overlay(ClaritasPalette.shellBorder(for: colorScheme))
            viewportButton(icon: "minus", label: "Zoom out") {
                withAnimation(.easeInOut(duration: 0.2)) {
                    userAdjustedViewport = true
                    committedScale = max(1, committedScale / 1.35)
                    if committedScale == 1 {
                        committedOffset = .zero
                    }
                }
            }
            Divider().frame(width: 28).overlay(ClaritasPalette.shellBorder(for: colorScheme))
            viewportButton(icon: "globe", label: "Show whole region") {
                resetViewport(); userAdjustedViewport = true
            }
        }
        .frame(width: ClaritasLayout.minimumTouchTarget)
        .background(ClaritasPalette.shellSurface(for: colorScheme).opacity(0.94), in: RoundedRectangle(cornerRadius: 9))
        .overlay(
            RoundedRectangle(cornerRadius: 9)
                .stroke(ClaritasPalette.shellBorder(for: colorScheme), lineWidth: 1)
        )
        .padding(10)
    }

    private func viewportButton(
        icon: String,
        label: String,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.caption.weight(.semibold))
                .foregroundStyle(ClaritasPalette.shellInk(for: colorScheme))
                .frame(width: ClaritasLayout.minimumTouchTarget, height: ClaritasLayout.minimumTouchTarget)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    private func resetViewport() {
        withAnimation(.easeInOut(duration: 0.22)) {
            userAdjustedViewport = false
            committedScale = 1
            committedOffset = .zero
        }
    }

    private func focus(on iso: String?, size: CGSize) {
        guard let iso = iso?.uppercased(),
              let coordinate = points.first(where: { $0.iso == iso })?.coordinate
                ?? CountryCentroidLookup.coordinate(for: iso) else {
            return
        }
        let projected = basePoint(coordinate, size: size)
        let center = CGPoint(x: size.width / 2, y: size.height / 2)
        let portraitWorkspace = allowsSingleFingerPan && (compactPresentation || size.height > size.width * 1.2)
        let nextScale: CGFloat = mapRegion == .global ? (portraitWorkspace ? 3.4 : 2.2) : 1.4
        withAnimation(.easeInOut(duration: 0.24)) {
            committedScale = nextScale
            committedOffset = CGSize(
                width: -nextScale * (projected.x - center.x),
                height: -nextScale * (projected.y - center.y)
            )
        }
    }

    private func distance(_ a:CGPoint,_ b:CGPoint)->CGFloat { hypot(a.x-b.x,a.y-b.y) }
    private func nearestVehicle(to point:CGPoint,size:CGSize)->TransportEntity? {
        transportEntities.compactMap { entity -> (TransportEntity,CGFloat)? in
            guard let lat = entity.latitude, let lon = entity.longitude else { return nil }
            let d = distance(point,project(CLLocationCoordinate2D(latitude:lat,longitude:lon),size:size));return d < 16 ? (entity,d) : nil
        }.min{$0.1 < $1.1}?.0
    }
    private func focusCoordinate(_ coordinate:CLLocationCoordinate2D,size:CGSize) {
        let point = basePoint(coordinate,size:size),center = CGPoint(x:size.width/2,y:size.height/2)
        withAnimation { committedScale = 5;committedOffset = CGSize(width:-5*(point.x-center.x),height:-5*(point.y-center.y)) }
    }
    private func drawTransport(context:GraphicsContext,size:CGSize) {
        var aircraft = context.resolve(Image(systemName:"airplane")); aircraft.shading = .color(ClaritasPalette.dataBlue(for:colorScheme))
        var vessel = context.resolve(Image(systemName:"ferry")); vessel.shading = .color(ClaritasPalette.orange)
        var portIcon = context.resolve(Image(systemName:"anchor")); portIcon.shading = .color(ClaritasPalette.shellInk(for:colorScheme))
        for entity in transportEntities.prefix(600) {
            guard let latitude = entity.latitude, let longitude = entity.longitude, contains(latitude:latitude,longitude:longitude) else { continue }
            let point = project(CLLocationCoordinate2D(latitude:latitude,longitude:longitude),size:size)
            var local = context
            local.translateBy(x:point.x,y:point.y)
            let glyph = entity.mode == .aviation ? aircraft : vessel
            if entity.mode == .aviation { local.rotate(by:.degrees((entity.heading ?? 90)-90)) }
            local.draw(glyph,in:CGRect(x:-7,y:-7,width:14,height:14))
        }
        for port in transportPorts {
            let point = project(CLLocationCoordinate2D(latitude:port.latitude,longitude:port.longitude),size:size)
            context.draw(portIcon,in:CGRect(x:point.x-7,y:point.y-7,width:14,height:14))
        }
    }

    private func drawGrid(context: GraphicsContext, size: CGSize) {
        let b = mapRegion.geographicBounds
        var grid = Path()
        for longitude in stride(from: ceil(b.minLon / 30) * 30, through: b.maxLon, by: 30) {
            for (index, latitude) in stride(from: b.minLat, through: b.maxLat, by: 3).enumerated() {
                let point = project(CLLocationCoordinate2D(latitude: latitude, longitude: longitude), size: size)
                if index == 0 { grid.move(to: point) } else { grid.addLine(to: point) }
            }
        }
        for latitude in stride(from: ceil(b.minLat / 30) * 30, through: b.maxLat, by: 30) {
            for (index, longitude) in stride(from: b.minLon, through: b.maxLon, by: 3).enumerated() {
                let point = project(CLLocationCoordinate2D(latitude: latitude, longitude: longitude), size: size)
                if index == 0 { grid.move(to: point) } else { grid.addLine(to: point) }
            }
        }
        context.stroke(grid, with: .color(ClaritasPalette.shellBorder(for: colorScheme)), lineWidth: 0.6)
    }

    private func drawLand(context: GraphicsContext, size: CGSize) {
        let values = Dictionary(points.map { ($0.iso, $0) }, uniquingKeysWith: { first, _ in first })
        let transform = fittedTransform(size: size)
        for boundary in NaturalEarthCountryBoundaries.shared.boundaries {
            let path = countryPath(boundary, transform: transform)
            let point = values[boundary.iso]
            let selected = boundary.iso == selectedCountry || boundary.iso == comparisonCountry
            let fill = point.map { Color(uiColor: SignalDensityColorScale.color(for: $0, mode: mode, points: points, dark: colorScheme == .dark)) }
                ?? (colorScheme == .dark ? Color(hex: "#23394F") : Color(hex: "#E8EDF2"))
            context.fill(path, with: .color(fill), style: FillStyle(eoFill: true))
            context.stroke(path, with: .color(selected ? ClaritasPalette.shellAccent(for: colorScheme) : ClaritasPalette.shellBorderStrong(for: colorScheme)), lineWidth: selected ? 1.8 : 0.6)
        }
    }

    private func countryPath(_ boundary: NaturalEarthCountryBoundary, transform: SignalMapTransform) -> Path {
        var path = Path()
        for ring in boundary.projectedRings {
            guard ring.count >= 3 else { continue }
            for (index, raw) in ring.enumerated() {
                let pixel = transform.point(rawX: raw.x, rawY: raw.y)
                let point = CGPoint(x: pixel.x, y: pixel.y)
                if index == 0 { path.move(to: point) } else { path.addLine(to: point) }
            }
            path.closeSubpath()
        }
        return path
    }

    private func country(at location: CGPoint, size: CGSize) -> String? {
        let transform = fittedTransform(size: size)
        return NaturalEarthCountryBoundaries.shared.boundaries.first {
            countryPath($0, transform: transform).contains(location, eoFill: true)
        }?.iso
    }

    private func contains(latitude: Double, longitude: Double) -> Bool {
        let bounds = mapRegion.geographicBounds
        return latitude.isFinite && longitude.isFinite && latitude >= bounds.minLat
            && latitude <= bounds.maxLat && longitude >= bounds.minLon && longitude <= bounds.maxLon
    }

    private var projection: SignalMapProjection {
        let b = mapRegion.geographicBounds
        return SignalMapProjection(minLongitude: b.minLon, maxLongitude: b.maxLon, minLatitude: b.minLat, maxLatitude: b.maxLat)
    }

    private func basePoint(_ coordinate: CLLocationCoordinate2D, size: CGSize) -> CGPoint {
        let p = projection.point(latitude: coordinate.latitude, longitude: coordinate.longitude, width: size.width, height: size.height)
        return CGPoint(x: p.x, y: p.y)
    }

    private func project(_ coordinate: CLLocationCoordinate2D, size: CGSize) -> CGPoint {
        let p = fittedTransform(size: size).point(latitude: coordinate.latitude, longitude: coordinate.longitude)
        return CGPoint(x: p.x, y: p.y)
    }

    private func fittedTransform(size: CGSize) -> SignalMapTransform {
        projection.fitted(width: size.width, height: size.height, zoom: committedScale, offsetX: committedOffset.width, offsetY: committedOffset.height)
    }
}

private struct CountryBubblePoint: Identifiable {
    let id: String
    let iso: String
    let valueLabel: String
    let detail: String
    let magnitude: Double
    let colorValue: Double
    let rank: Int
    let coordinate: CLLocationCoordinate2D
}

enum CountryCentroidLookup {
    private static let values: [String: CLLocationCoordinate2D] = [
        "US": CLLocationCoordinate2D(latitude: 37.0902, longitude: -95.7129),
        "CA": CLLocationCoordinate2D(latitude: 56.1304, longitude: -106.3468),
        "MX": CLLocationCoordinate2D(latitude: 23.6345, longitude: -102.5528),
        "BR": CLLocationCoordinate2D(latitude: -14.235, longitude: -51.9253),
        "AR": CLLocationCoordinate2D(latitude: -38.4161, longitude: -63.6167),
        "CL": CLLocationCoordinate2D(latitude: -35.6751, longitude: -71.543),
        "CO": CLLocationCoordinate2D(latitude: 4.5709, longitude: -74.2973),
        "PE": CLLocationCoordinate2D(latitude: -9.19, longitude: -75.0152),
        "BO": CLLocationCoordinate2D(latitude: -16.2902, longitude: -63.5887),
        "EC": CLLocationCoordinate2D(latitude: -1.8312, longitude: -78.1834),
        "VE": CLLocationCoordinate2D(latitude: 6.4238, longitude: -66.5897),
        "UY": CLLocationCoordinate2D(latitude: -32.5228, longitude: -55.7658),
        "PY": CLLocationCoordinate2D(latitude: -23.4425, longitude: -58.4438),
        "CR": CLLocationCoordinate2D(latitude: 9.7489, longitude: -83.7534),
        "PA": CLLocationCoordinate2D(latitude: 8.538, longitude: -80.7821),
        "GT": CLLocationCoordinate2D(latitude: 15.7835, longitude: -90.2308),
        "DO": CLLocationCoordinate2D(latitude: 18.7357, longitude: -70.1627),
        "CU": CLLocationCoordinate2D(latitude: 21.5218, longitude: -77.7812),
        "GB": CLLocationCoordinate2D(latitude: 55.3781, longitude: -3.436),
        "IE": CLLocationCoordinate2D(latitude: 53.1424, longitude: -7.6921),
        "FR": CLLocationCoordinate2D(latitude: 46.2276, longitude: 2.2137),
        "DE": CLLocationCoordinate2D(latitude: 51.1657, longitude: 10.4515),
        "ES": CLLocationCoordinate2D(latitude: 40.4637, longitude: -3.7492),
        "IT": CLLocationCoordinate2D(latitude: 41.8719, longitude: 12.5674),
        "PT": CLLocationCoordinate2D(latitude: 39.3999, longitude: -8.2245),
        "NL": CLLocationCoordinate2D(latitude: 52.1326, longitude: 5.2913),
        "BE": CLLocationCoordinate2D(latitude: 50.5039, longitude: 4.4699),
        "CH": CLLocationCoordinate2D(latitude: 46.8182, longitude: 8.2275),
        "AT": CLLocationCoordinate2D(latitude: 47.5162, longitude: 14.5501),
        "SE": CLLocationCoordinate2D(latitude: 60.1282, longitude: 18.6435),
        "NO": CLLocationCoordinate2D(latitude: 60.472, longitude: 8.4689),
        "DK": CLLocationCoordinate2D(latitude: 56.2639, longitude: 9.5018),
        "FI": CLLocationCoordinate2D(latitude: 61.9241, longitude: 25.7482),
        "PL": CLLocationCoordinate2D(latitude: 51.9194, longitude: 19.1451),
        "UA": CLLocationCoordinate2D(latitude: 48.3794, longitude: 31.1656),
        "RO": CLLocationCoordinate2D(latitude: 45.9432, longitude: 24.9668),
        "CZ": CLLocationCoordinate2D(latitude: 49.8175, longitude: 15.473),
        "HU": CLLocationCoordinate2D(latitude: 47.1625, longitude: 19.5033),
        "GR": CLLocationCoordinate2D(latitude: 39.0742, longitude: 21.8243),
        "TR": CLLocationCoordinate2D(latitude: 38.9637, longitude: 35.2433),
        "IS": CLLocationCoordinate2D(latitude: 64.9631, longitude: -19.0208),
        "EE": CLLocationCoordinate2D(latitude: 58.5953, longitude: 25.0136),
        "LV": CLLocationCoordinate2D(latitude: 56.8796, longitude: 24.6032),
        "LT": CLLocationCoordinate2D(latitude: 55.1694, longitude: 23.8813),
        "BG": CLLocationCoordinate2D(latitude: 42.7339, longitude: 25.4858),
        "HR": CLLocationCoordinate2D(latitude: 45.1, longitude: 15.2),
        "RS": CLLocationCoordinate2D(latitude: 44.0165, longitude: 21.0059),
        "SK": CLLocationCoordinate2D(latitude: 48.669, longitude: 19.699),
        "SI": CLLocationCoordinate2D(latitude: 46.1512, longitude: 14.9955),
        "RU": CLLocationCoordinate2D(latitude: 61.524, longitude: 105.3188),
        "EG": CLLocationCoordinate2D(latitude: 26.8206, longitude: 30.8025),
        "NG": CLLocationCoordinate2D(latitude: 9.082, longitude: 8.6753),
        "ZA": CLLocationCoordinate2D(latitude: -30.5595, longitude: 22.9375),
        "KE": CLLocationCoordinate2D(latitude: -0.0236, longitude: 37.9062),
        "DZ": CLLocationCoordinate2D(latitude: 28.0339, longitude: 1.6596),
        "MA": CLLocationCoordinate2D(latitude: 31.7917, longitude: -7.0926),
        "GH": CLLocationCoordinate2D(latitude: 7.9465, longitude: -1.0232),
        "ET": CLLocationCoordinate2D(latitude: 9.145, longitude: 40.4897),
        "TZ": CLLocationCoordinate2D(latitude: -6.369, longitude: 34.8888),
        "UG": CLLocationCoordinate2D(latitude: 1.3733, longitude: 32.2903),
        "AO": CLLocationCoordinate2D(latitude: -11.2027, longitude: 17.8739),
        "ZM": CLLocationCoordinate2D(latitude: -13.1339, longitude: 27.8493),
        "ZW": CLLocationCoordinate2D(latitude: -19.0154, longitude: 29.1549),
        "MZ": CLLocationCoordinate2D(latitude: -18.6657, longitude: 35.5296),
        "SD": CLLocationCoordinate2D(latitude: 12.8628, longitude: 30.2176),
        "SN": CLLocationCoordinate2D(latitude: 14.4974, longitude: -14.4524),
        "AE": CLLocationCoordinate2D(latitude: 23.4241, longitude: 53.8478),
        "SA": CLLocationCoordinate2D(latitude: 23.8859, longitude: 45.0792),
        "IL": CLLocationCoordinate2D(latitude: 31.0461, longitude: 34.8516),
        "IQ": CLLocationCoordinate2D(latitude: 33.2232, longitude: 43.6793),
        "JO": CLLocationCoordinate2D(latitude: 30.5852, longitude: 36.2384),
        "QA": CLLocationCoordinate2D(latitude: 25.3548, longitude: 51.1839),
        "KW": CLLocationCoordinate2D(latitude: 29.3117, longitude: 47.4818),
        "OM": CLLocationCoordinate2D(latitude: 21.4735, longitude: 55.9754),
        "IN": CLLocationCoordinate2D(latitude: 20.5937, longitude: 78.9629),
        "PK": CLLocationCoordinate2D(latitude: 30.3753, longitude: 69.3451),
        "BD": CLLocationCoordinate2D(latitude: 23.685, longitude: 90.3563),
        "LK": CLLocationCoordinate2D(latitude: 7.8731, longitude: 80.7718),
        "CN": CLLocationCoordinate2D(latitude: 35.8617, longitude: 104.1954),
        "JP": CLLocationCoordinate2D(latitude: 36.2048, longitude: 138.2529),
        "KR": CLLocationCoordinate2D(latitude: 35.9078, longitude: 127.7669),
        "VN": CLLocationCoordinate2D(latitude: 14.0583, longitude: 108.2772),
        "TH": CLLocationCoordinate2D(latitude: 15.87, longitude: 100.9925),
        "MM": CLLocationCoordinate2D(latitude: 21.9162, longitude: 95.956),
        "KH": CLLocationCoordinate2D(latitude: 12.5657, longitude: 104.991),
        "TW": CLLocationCoordinate2D(latitude: 23.6978, longitude: 120.9605),
        "HK": CLLocationCoordinate2D(latitude: 22.3193, longitude: 114.1694),
        "KZ": CLLocationCoordinate2D(latitude: 48.0196, longitude: 66.9237),
        "MY": CLLocationCoordinate2D(latitude: 4.2105, longitude: 101.9758),
        "SG": CLLocationCoordinate2D(latitude: 1.3521, longitude: 103.8198),
        "ID": CLLocationCoordinate2D(latitude: -0.7893, longitude: 113.9213),
        "PH": CLLocationCoordinate2D(latitude: 12.8797, longitude: 121.774),
        "AU": CLLocationCoordinate2D(latitude: -25.2744, longitude: 133.7751),
        "NZ": CLLocationCoordinate2D(latitude: -40.9006, longitude: 174.886),
        "PG": CLLocationCoordinate2D(latitude: -6.315, longitude: 143.9555),
        "FJ": CLLocationCoordinate2D(latitude: -17.7134, longitude: 178.065)
    ]

    static func coordinate(for iso2: String) -> CLLocationCoordinate2D? {
        values[iso2.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()]
    }
}

#if DEBUG
/// CI-only visual review of the actual native map with a captured overview.
/// Data is staged in the simulator container; no fixture is bundled or used
/// by production, and this launch path does not exist in App Store builds.
@MainActor
struct SignalMapSnapshotReview: View {
    private struct ContextFixture: Decodable {
        let event: IntelligenceEventDetail
        let transport: EventTransportDetail?
        let leadership: [CountryLeadership]?
        let weather: [CountryWeather]
        let market: CountryMarketDetail
        let scoped_transport: TransportOverview?
        let port_activity: TransportPortActivity?
    }
    @StateObject private var model: AppModel
    private let fixtureError: String?

    init() {
        let review = AppModel()
        var loadError: String?
        do {
            let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            let decoder = JSONDecoder()
            decoder.dateDecodingStrategy = .custom { decoder in
                let value = try decoder.singleValueContainer().decode(String.self)
                guard let date = APIDateParser.parse(value) else {
                    throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Invalid review date"))
                }
                return date
            }
            review.installMapReview(try decoder.decode(IntelligenceOverview.self, from: Data(contentsOf: documents.appendingPathComponent("MapOverview.json"))))
            review.authStatus = .authed
            UserDefaults.standard.set(!ProcessInfo.processInfo.arguments.contains("-qa-map-light"), forKey: "THEME_DARK")
            if ["-qa-country-snapshot", "-qa-event-snapshot", "-qa-transport-snapshot", "-qa-markets-snapshot"].contains(where: { ProcessInfo.processInfo.arguments.contains($0) }) {
                let context = try decoder.decode(ContextFixture.self, from: Data(contentsOf: documents.appendingPathComponent("WorldContext.json")))
                review.leadership = context.leadership ?? []
                review.weather = context.weather
                review.countryMarkets = [context.market.summary]
                review.mapReviewEvent = context.event
                review.mapReviewTransport = context.transport
                review.mapReviewScopedTransport = context.scoped_transport
                review.mapReviewPortActivity = context.port_activity
                review.mapReviewMarket = context.market
                if ProcessInfo.processInfo.arguments.contains("-qa-transport-snapshot"), context.scoped_transport == nil {
                    throw CocoaError(.coderReadCorrupt)
                }
                if ProcessInfo.processInfo.arguments.contains("-qa-transport-snapshot") || ProcessInfo.processInfo.arguments.contains("-qa-markets-snapshot") { review.selectedCountry = context.weather.first?.country }
                if ProcessInfo.processInfo.arguments.contains("-qa-country-snapshot") { review.selectedCountry = context.weather.first?.country }
                if ProcessInfo.processInfo.arguments.contains("-qa-event-snapshot") { review.selectIntelligenceEvent(context.event.event) }
            }
            if ProcessInfo.processInfo.arguments.contains("-qa-briefing-snapshot") {
                review.dailyBriefing = try decoder.decode(DailySignalBriefing.self, from: Data(contentsOf: documents.appendingPathComponent("DailyBriefing.json")))
            }
        } catch { loadError = String(describing: error) }
        _model = StateObject(wrappedValue: review)
        fixtureError = loadError
    }

    var body: some View {
        RootView().environmentObject(model)
        .preferredColorScheme(ProcessInfo.processInfo.arguments.contains("-qa-map-light") ? .light : .dark)
        .task {
            let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            let landscape = ProcessInfo.processInfo.arguments.contains("-qa-landscape")
            var orientationError: String?
            var geometryReady = false
            for attempt in 0..<40 {
                if let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first(where: { $0.activationState == .foregroundActive }),
                   let window = scene.windows.first(where: { $0.isKeyWindow }) {
                    if attempt % 8 == 0 {
                        window.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations()
                        scene.requestGeometryUpdate(.iOS(interfaceOrientations: landscape ? .landscapeLeft : .portrait)) { error in
                            orientationError = error.localizedDescription
                        }
                    }
                    let bounds = window.bounds
                    if landscape ? bounds.width > bounds.height : bounds.height > bounds.width {
                        geometryReady = true
                        break
                    }
                }
                try? await Task.sleep(nanoseconds: 250_000_000)
            }
            let error = fixtureError ?? (geometryReady ? nil : "Snapshot orientation not reached: \(orientationError ?? "window size did not change")")
            let filename = error == nil ? "map-review-ready" : "map-review-error"
            try? Data((error ?? "ready").utf8).write(to: documents.appendingPathComponent(filename))
        }
    }
}
#endif

/// Lightweight retained market context remains visible before opening the market explorer.
private struct ScopeMarketGlance: View {
    let country: String?
    let onOpen: () -> Void
    @EnvironmentObject private var model: AppModel
    private var rows: [CountryMarketOverview] {
        let available = model.countryMarkets.filter { country == nil || $0.country.uppercased() == country?.uppercased() }
        return Array(available.sorted { abs($0.index_change_percent ?? $0.fx_change_percent ?? 0) > abs($1.index_change_percent ?? $1.fx_change_percent ?? 0) }.prefix(3))
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Button(action: onOpen) {
                HStack { Label("Markets & economy", systemImage: "chart.line.uptrend.xyaxis"); Spacer(); Image(systemName: "chevron.right") }
                    .font(.subheadline.weight(.semibold)).frame(minHeight: 44)
            }.buttonStyle(.plain)
            ForEach(rows) { row in
                HStack(alignment: .top) {
                    Text(row.country).font(.caption.weight(.semibold))
                    if let change = row.index_change_percent {
                        Text("\(row.index_name ?? "Benchmark") \(String(format: "%+.1f%%", change)) · \(row.index_period_end ?? "period unavailable")")
                            .font(.caption).foregroundStyle(.secondary)
                    } else if let change = row.fx_change_percent {
                        Text("\(row.currency ?? "FX") vs EUR \(String(format: "%+.1f%%", change)) · \(row.fx_period_end ?? "period unavailable")")
                            .font(.caption).foregroundStyle(.secondary)
                    } else { Text("Macro profile available").font(.caption).foregroundStyle(.secondary) }
                }
            }
            if rows.isEmpty {
                Text(model.isLoadingMarketGlance ? "Loading saved market context…" : "Explore market benchmarks, currencies, energy and economic context.")
                    .font(.caption).foregroundStyle(.secondary)
            } else if country == nil {
                Text("Largest available moves; benchmark and currency periods differ.").font(.caption2).foregroundStyle(.secondary)
            }
        }.padding(12).brandGlass(cornerRadius: 14)
        .task { await model.loadMarketGlance() }
    }
}


private extension IntelligenceEvent {
    var isCountryReportingPin: Bool {
        let type = location_type?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
        return ["country", "country_centroid", "admin", "admin1", "administrative_area"].contains(type) || latitude == nil || longitude == nil
    }

    var overviewMapCoordinate: CLLocationCoordinate2D? {
        if !isCountryReportingPin, let latitude, let longitude,
           latitude.isFinite, longitude.isFinite, (-90...90).contains(latitude), (-180...180).contains(longitude) {
            return CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
        }
        guard imagery != nil, imagery?.source_kind != "satellite", let country = primary_country_iso2 else { return nil }
        return CountryCentroidLookup.coordinate(for: country)
    }
}
