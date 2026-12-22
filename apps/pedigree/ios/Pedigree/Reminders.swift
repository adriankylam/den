import Foundation
import UserNotifications

/// Reminders (More › Settings): a notification at the chosen hour (9 am at first) on each birthday and anniversary. iOS keeps at most
/// 64 waiting notifications per app, so only the next 60 are scheduled, again on every refresh.
enum Reminders {
    static let key = "remind"
    static var isOn: Bool { UserDefaults.standard.bool(forKey: key) }
    /// The hour reminders arrive (More › Settings), 9 am unless changed.
    static var hour: Int {
        get { UserDefaults.standard.object(forKey: "remindHour") as? Int ?? 9 }
        set { UserDefaults.standard.set(newValue, forKey: "remindHour") }
    }

    /// Asks for permission; true if reminders are now on.
    static func turnOn(_ cache: PeopleCache) async -> Bool {
        let granted = (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])) ?? false
        UserDefaults.standard.set(granted, forKey: key)
        if granted { reschedule(cache) }
        return granted
    }

    static func turnOff() {
        UserDefaults.standard.set(false, forKey: key)
        UNUserNotificationCenter.current().removeAllPendingNotificationRequests()
    }

    static func reschedule(_ cache: PeopleCache) {
        guard isOn, !cache.people.isEmpty else { return }
        let center = UNUserNotificationCenter.current()
        center.removeAllPendingNotificationRequests()
        let soon = Occasions.upcoming(cache, within: 366).filter { $0.kind != .remembrance }.prefix(60)
        for o in soon {
            let names = o.people.compactMap { cache.people[$0]?.fullName }.joined(separator: " and ")
            let content = UNMutableNotificationContent()
            content.title = o.kind == .birthday ? "\(names)'s birthday" : "\(names)'s anniversary"
            content.body = o.what
            content.sound = .default
            content.userInfo = ["person": o.people.first ?? ""]
            var when = Calendar.current.dateComponents([.year, .month, .day], from: o.date)
            when.hour = hour
            if o.days == 0 && Calendar.current.component(.hour, from: Date()) >= hour { continue } // already past today
            center.add(UNNotificationRequest(identifier: "o-\(o.id)-\(when.year ?? 0)", content: content,
                                             trigger: UNCalendarNotificationTrigger(dateMatching: when, repeats: false)))
        }
    }
}
