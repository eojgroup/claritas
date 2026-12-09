import XCTest
@testable import ClaritasAppleModels

final class OverviewMapPinTests: XCTestCase {
    private func pin(_ id: String, _ lat: Double, _ lon: Double, _ priority: Double) -> OverviewMapPin {
        OverviewMapPin(id: id, latitude: lat, longitude: lon, title: id, country: nil, domains: ["news", "social"], priority: priority)
    }

    func testRegionalLeadersAppearBeforeAdditionalDevelopments() {
        let candidates = [pin("US", 40, -100, 100), pin("US2", 45, -90, 99), pin("BR", -15, -50, 80),
                          pin("ZA", -30, 25, 70), pin("DE", 50, 10, 60), pin("JP", 36, 138, 50), pin("AU", -25, 133, 40)]
        let result = OverviewMapPin.select(candidates, limit: 6)
        XCTAssertEqual(result.map(\.id), ["US", "BR", "ZA", "DE", "JP", "AU"])
        XCTAssertEqual(result.first?.domains, ["news", "social"])
    }

    func testCountryRegionKeepsTheMiddleEastOutOfTheAfricaSlot() {
        var iraq = pin("IQ", 33, 44, 100)
        iraq.mapRegion = "Asia"
        var japan = pin("JP", 36, 138, 90)
        japan.mapRegion = "Asia"
        var ghana = pin("GH", 8, -1, 60)
        ghana.mapRegion = "Africa"
        XCTAssertEqual(OverviewMapPin.select([iraq, japan, ghana], limit: 2).map(\.id), ["IQ", "GH"])
    }

    func testPreviousSnapshotsRemainReadableWithoutRegionMetadata() throws {
        let data = Data(#"{"id":"one","latitude":50,"longitude":10,"title":"Port update","country":"DE","domains":["news"],"priority":0.8}"#.utf8)
        let value = try JSONDecoder().decode(OverviewMapPin.self, from: data)
        XCTAssertNil(value.mapRegion)
        XCTAssertEqual(OverviewMapPin.select([value]).first?.id, "one")
    }

    func testInvalidCoordinatesDuplicatesAndEmptyDataDoNotCreateMarkers() {
        let valid = pin("one", 50, 10, 50)
        let result = OverviewMapPin.select([valid, valid, pin("bad", .nan, 10, 1), pin("ocean", 100, 20, 1), pin("infinity", 0, 0, .infinity)])
        XCTAssertEqual(result.map(\.id), ["one"])
        XCTAssertTrue(OverviewMapPin.select([]).isEmpty)
        XCTAssertTrue(OverviewMapPin.select([valid], limit: 0).isEmpty)
    }
}
