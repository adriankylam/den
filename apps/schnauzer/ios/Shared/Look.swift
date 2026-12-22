import SwiftUI

// The web page's status colours, light and dark.
extension Color {
    static let good = Color(light: 0x1A7F37, dark: 0x3FB950)
    static let warn = Color(light: 0x9A6700, dark: 0xD29922)
    static let bad = Color(light: 0xCF222E, dark: 0xF85149)

    private init(light: Int, dark: Int) {
        self.init(uiColor: UIColor { traits in
            let hex = traits.userInterfaceStyle == .dark ? dark : light
            return UIColor(red: CGFloat(hex >> 16 & 0xFF) / 255, green: CGFloat(hex >> 8 & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
        })
    }
}

extension Status {
    var symbol: String { report == nil ? "clock" : isOffline ? "wifi.slash" : attention.isEmpty ? "checkmark.circle.fill" : "exclamationmark.triangle.fill" }
    var color: Color { report == nil ? .secondary : isOffline || !attention.isEmpty ? .bad : .good }
}
