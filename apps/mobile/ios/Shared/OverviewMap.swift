import Foundation
import SwiftUI

/// Shared by iPhone, iPad and Watch widgets. Natural Earth outlines use an
/// equirectangular projection; dots refer only to saved, geolocated developments.
struct OverviewMapVisual: View {
    let pins: [OverviewMapPin]
    var monochrome = false
    @Environment(\.colorScheme) private var colorScheme

    private static let land: [[[Double]]] = {
        guard let url = Bundle.main.url(forResource: "OverviewLand", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let rings = try? JSONDecoder().decode([[[Double]]].self, from: data) else { return [] }
        return rings
    }()

    var body: some View {
        Canvas { context, size in
            let scale = min(size.width / 360, size.height / 144)
            let mapWidth = 360 * scale, mapHeight = 144 * scale
            let origin = CGPoint(x: (size.width - mapWidth) / 2, y: (size.height - mapHeight) / 2)
            func point(_ lat: Double, _ lon: Double) -> CGPoint {
                CGPoint(x: origin.x + (lon + 180) * scale, y: origin.y + (84 - min(84, max(-60, lat))) * scale)
            }
            let landColor: Color = monochrome ? .white.opacity(0.35) : colorScheme == .dark
                ? Color(red: 0.24, green: 0.36, blue: 0.48) : Color(red: 0.69, green: 0.76, blue: 0.82)
            for ring in Self.land {
                var path = Path()
                for (index, coordinate) in ring.enumerated() where coordinate.count >= 2 {
                    let p = point(coordinate[1], coordinate[0])
                    if index == 0 { path.move(to: p) } else { path.addLine(to: p) }
                }
                path.closeSubpath()
                context.fill(path, with: .color(landColor))
            }
            for (index, pin) in pins.enumerated() {
                let p = point(pin.latitude, pin.longitude)
                let radius: CGFloat = index == 0 ? 4 : 2.5
                let dot = Path(ellipseIn: CGRect(x: p.x - radius, y: p.y - radius, width: radius * 2, height: radius * 2))
                let accent: Color = monochrome ? .white : colorScheme == .dark
                    ? Color(red: 0.95, green: 0.67, blue: 0.44) : Color(red: 0.63, green: 0.29, blue: 0.11)
                context.fill(dot, with: .color(accent))
                if index == 0 {
                    context.stroke(Path(ellipseIn: CGRect(x: p.x - 7, y: p.y - 7, width: 14, height: 14)), with: .color(accent.opacity(0.7)), lineWidth: 1)
                }
            }
        }
        .accessibilityLabel("World map, \(pins.count) saved priority developments")
        .accessibilityValue(pins.first?.title ?? "No geolocated developments saved")
        .accessibilityHint("Open Claritas to explore developments and sources")
    }
}
