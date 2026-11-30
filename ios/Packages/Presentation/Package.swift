// swift-tools-version: 6.0
import PackageDescription

// Presentación (SwiftUI + MVI). Depende solo de Domain: no conoce la red ni el token.
let package = Package(
    name: "Presentation",
    defaultLocalization: "es",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "Presentation", targets: ["Presentation"])
    ],
    dependencies: [
        .package(path: "../Domain")
    ],
    targets: [
        .target(name: "Presentation", dependencies: ["Domain"]),
        .testTarget(name: "PresentationTests", dependencies: ["Presentation", "Domain"])
    ]
)
