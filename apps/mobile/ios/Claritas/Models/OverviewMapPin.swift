import Foundation

/// A bounded presentation snapshot, never a new evidence or correlation record.
struct OverviewMapPin: Codable, Identifiable {
    let id: String
    let latitude: Double
    let longitude: Double
    let title: String
    let country: String?
    let domains: [String]
    let priority: Double
    var mapRegion: String? = nil

    private var region: Int {
        switch mapRegion?.lowercased() {
        case "north america": return 0
        case "south america": return 1
        case "africa": return 2
        case "europe": return 3
        case "asia": return 4
        case "oceania": return 5
        default: break
        }
        if longitude < -30 { return latitude >= 13 ? 0 : 1 }
        if longitude < 55 && latitude < 36 { return 2 }
        if longitude < 60 && latitude >= 36 { return 3 }
        return latitude < -10 && longitude > 110 ? 5 : 4
    }

    /// Regional representation first, then additional priorities. No synthetic markers.
    static func select(_ candidates: [OverviewMapPin], limit: Int = 16) -> [OverviewMapPin] {
        guard limit > 0 else { return [] }
        var seen = Set<String>()
        let ranked = candidates.filter {
            $0.latitude.isFinite && $0.longitude.isFinite && $0.priority.isFinite &&
            (-90...90).contains($0.latitude) && (-180...180).contains($0.longitude) && seen.insert($0.id).inserted
        }.sorted { $0.priority == $1.priority ? $0.id < $1.id : $0.priority > $1.priority }
        var regions = Set<Int>()
        let leaders = ranked.filter { regions.insert($0.region).inserted }
        let leaderIDs = Set(leaders.map(\.id))
        return Array((leaders + ranked.filter { !leaderIDs.contains($0.id) }).prefix(limit))
    }
}
