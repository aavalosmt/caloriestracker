// swift-tools-version: 6.0
import PackageDescription

// Implementa los protocolos del dominio contra la API. Es la única capa que conoce el JSON y el token.
let package = Package(
    name: "Data",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "Data", targets: ["Data"])
    ],
    dependencies: [
        .package(path: "../Domain")
    ],
    targets: [
        .target(name: "Data", dependencies: ["Domain"]),
        .testTarget(name: "DataTests", dependencies: ["Data", "Domain"], resources: [.copy("Fixtures")])
    ]
)
