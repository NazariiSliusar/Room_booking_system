// Stub data shown until the backend is connected (see config.js).
// Generated from the designs: numbers are negative, text is prefixed with "-", so stubs are easy to spot.
// Live mode (js/live-data.js) builds the same shape per page from Supabase.
// filters.buildings / defaultBuilding / defaultFloor fill the building and floor controls (filters.js).
// Seat counts (capacity / seats) are used by the capacity filter.
// status (free | reserved | occupied | ghost | offline) is a machine value, not shown as text: it picks the panel badge style.
window.STUB_DATA = {
  "timeline": {
    "filters": {
      "buildings": [
        {
          "id": "B3",
          "name": "-Building B3",
          "floors": [
            -1,
            -2,
            -3
          ]
        },
        {
          "id": "Z",
          "name": "-Library (Z)",
          "floors": [
            -1,
            -2,
            -3
          ]
        }
      ],
      "defaultBuilding": "B3",
      "defaultFloor": -2
    },
    "now": {
      "time": "-13:27"
    },
    "rooms": [
      {
        "id": "-B3-F2-101",
        "capacity": "-4",
        "statusLabel": "-Free",
        "people": "-1",
        "bookings": [
          {
            "title": "-Seminar S1"
          },
          {
            "title": "-Study group"
          }
        ],
        "status": "free",
        "type": "-Study room",
        "floor": "-Floor 2"
      },
      {
        "id": "-B3-F2-102",
        "capacity": "-12",
        "statusLabel": "-Occupied",
        "people": "-8",
        "bookings": [
          {
            "title": "-Tutorial"
          },
          {
            "title": "-Software Arch",
            "people": "-8"
          }
        ],
        "status": "occupied",
        "type": "-Group room",
        "floor": "-Floor 2"
      },
      {
        "id": "-B3-F2-104",
        "capacity": "-8",
        "statusLabel": "-Ghost",
        "people": "-1",
        "bookings": [
          {
            "title": "-Workshop",
            "releasesIn": "-12:40"
          },
          {
            "title": "-Thesis mtg"
          }
        ],
        "status": "ghost",
        "type": "-Seminar Room",
        "floor": "-Floor 2",
        "releasesIn": "-12:40",
        "emptyMinutes": "-32"
      },
      {
        "id": "-Lecture Hall",
        "capacity": "-60",
        "statusLabel": "-Occupied",
        "people": "-42",
        "bookings": [
          {
            "title": "-Intro to Math"
          },
          {
            "title": "-Physics I",
            "people": "-42"
          },
          {
            "title": "-Exam prep"
          }
        ],
        "status": "occupied",
        "type": "-Lecture hall",
        "floor": "-Floor 2"
      }
    ],
    "selected": {
      "id": "-B3-F2-104",
      "type": "-Seminar Room",
      "floor": "-Floor 2",
      "statusLabel": "-Ghost",
      "people": "-1",
      "releasesIn": "-12:40",
      "emptyMinutes": "-32"
    }
  },
  "booking": {
    "room": {
      "id": "-B3-F2-104",
      "type": "-Seminar Room",
      "statusLabel": "-Free",
      "people": "-1"
    },
    "form": {
      "date": "-Today, Thu 27 Nov",
      "startOptions": [
        "-13:45",
        "-14:00",
        "-14:15",
        "-14:30"
      ],
      "endOptions": [
        "-15:00 (leaves a 15-min gap)",
        "-15:15"
      ]
    },
    "validation": {
      "minutes": "-60"
    },
    "timeline": {
      "bookings": [
        {
          "title": "-Seminar S1"
        },
        {
          "title": "-Study group"
        },
        {
          "title": "-Workshop"
        }
      ]
    },
    "selection": {
      "time": "-14:15-15:15"
    },
    "now": {
      "time": "-13:27"
    },
    "summary": {
      "date": "-Today, 27 Nov",
      "time": "-14:15 - 15:15",
      "durationMinutes": "-60",
      "changeDeadline": "-13:15"
    }
  },
  "map": {
    "floor": {
      "building": "-Library",
      "name": "-Floor 3",
      "roomCount": "-10",
      "freeCount": "-3"
    },
    "rooms": [
      {
        "label": "-04c",
        "people": "-1",
        "summary": "-Z.3.04c, Free, 0 people. Free all day",
        "capacity": -6,
        "id": "-Z.3.04c",
        "status": "free",
        "statusLabel": "-Free",
        "type": "-Group room",
        "floor": "-Library, floor 3"
      },
      {
        "label": "-04b",
        "people": "-5",
        "summary": "-Z.3.04b, Occupied, 5 people. Until 14:30 · Software Eng.",
        "capacity": -6,
        "id": "-Z.3.04b",
        "status": "occupied",
        "statusLabel": "-Occupied",
        "type": "-Group room",
        "floor": "-Library, floor 3"
      },
      {
        "label": "-04d",
        "people": "-1",
        "summary": "-Z.3.04d, Reserved, 0 people. Next: 14:00–15:30 · Study group",
        "capacity": -6,
        "id": "-Z.3.04d",
        "status": "reserved",
        "statusLabel": "-Reserved",
        "type": "-Group room",
        "floor": "-Library, floor 3"
      },
      {
        "label": "-04a",
        "people": "-1",
        "summary": "-Z.3.04a, Free, 0 people. Next: 16:00–17:00",
        "capacity": -6,
        "id": "-Z.3.04a",
        "status": "free",
        "statusLabel": "-Free",
        "type": "-Group room",
        "floor": "-Library, floor 3"
      },
      {
        "label": "-02b",
        "people": "-1",
        "summary": "-Z.3.02b, Offline. Device offline — status may be outdated",
        "capacity": -4,
        "id": "-Z.3.02b",
        "status": "offline",
        "statusLabel": "-Offline",
        "type": "-Study room",
        "floor": "-Library, floor 3"
      },
      {
        "label": "-03",
        "people": "-1",
        "summary": "-Z.3.03, Ghost, 0 people. Workshop · releases in 12:40",
        "capacity": -8,
        "id": "-Z.3.03",
        "status": "ghost",
        "statusLabel": "-Ghost",
        "type": "-Group room",
        "floor": "-Library, floor 3",
        "releasesIn": "-12:40",
        "emptyMinutes": "-32"
      },
      {
        "label": "-01c",
        "people": "-1",
        "summary": "-Z.3.01c, Free, 0 people. Next: 15:00–16:00",
        "capacity": -12,
        "id": "-Z.3.01c",
        "status": "free",
        "statusLabel": "-Free",
        "type": "-Project area",
        "floor": "-Library, floor 3"
      },
      {
        "label": "-01a",
        "people": "-3",
        "summary": "-Z.3.01a, Occupied, 3 people. Until 14:00 · Tutorial",
        "capacity": -4,
        "id": "-Z.3.01a",
        "status": "occupied",
        "statusLabel": "-Occupied",
        "type": "-Study room",
        "floor": "-Library, floor 3"
      },
      {
        "label": "-01b",
        "people": "-1",
        "summary": "-Z.3.01b, Reserved, 0 people. Next: 13:45–15:15 · Thesis mtg",
        "capacity": -4,
        "id": "-Z.3.01b",
        "status": "reserved",
        "statusLabel": "-Reserved",
        "type": "-Study room",
        "floor": "-Library, floor 3"
      },
      {
        "label": "-Quiet room",
        "people": "-23",
        "summary": "-Stiller Lesesaal, Occupied, 23 people. Quiet reading room · 23 people",
        "capacity": -40,
        "id": "-Stiller Lesesaal",
        "status": "occupied",
        "statusLabel": "-Occupied",
        "type": "-Quiet reading room",
        "floor": "-Library, floor 3"
      }
    ],
    "selected": {
      "id": "-Z.3.03",
      "type": "-Group room",
      "floor": "-Library, floor 3",
      "statusLabel": "-Ghost",
      "people": "-1",
      "releasesIn": "-12:40",
      "emptyMinutes": "-32"
    },
    "filters": {
      "buildings": [
        {
          "id": "B3",
          "name": "-Building B3",
          "floors": [
            -1,
            -2,
            -3
          ]
        },
        {
          "id": "Z",
          "name": "-Library (Z)",
          "floors": [
            -1,
            -2,
            -3
          ]
        }
      ],
      "defaultBuilding": "Z",
      "defaultFloor": -3
    }
  },
  "list": {
    "floor": {
      "building": "-Library",
      "name": "-Floor 3",
      "roomCount": "-10",
      "freeCount": "-3"
    },
    "rows": [
      {
        "room": "-Z.3.03",
        "type": "-Group room",
        "seats": "-8",
        "people": "-1",
        "statusLabel": "-Ghost",
        "releasesIn": "-12:40",
        "booking": "-Workshop · now",
        "status": "ghost",
        "floor": "-Library, floor 3",
        "emptyMinutes": "-32"
      },
      {
        "room": "-Z.3.04b",
        "type": "-Group room",
        "seats": "-6",
        "people": "-5",
        "statusLabel": "-Occupied",
        "booking": "-Software Eng. · to 14:30",
        "status": "occupied",
        "floor": "-Library, floor 3"
      },
      {
        "room": "-Z.3.01a",
        "type": "-Study room",
        "seats": "-4",
        "people": "-3",
        "statusLabel": "-Occupied",
        "booking": "-Tutorial · to 14:00",
        "status": "occupied",
        "floor": "-Library, floor 3"
      },
      {
        "room": "-Quiet room",
        "type": "-Stiller Lesesaal",
        "seats": "-40",
        "people": "-23",
        "statusLabel": "-Occupied",
        "booking": "-Open access",
        "status": "occupied",
        "floor": "-Library, floor 3"
      },
      {
        "room": "-Z.3.04d",
        "type": "-Group room",
        "seats": "-6",
        "people": "-1",
        "statusLabel": "-Reserved",
        "booking": "-14:00–15:30 · Study group",
        "status": "reserved",
        "floor": "-Library, floor 3"
      },
      {
        "room": "-Z.3.01b",
        "type": "-Study room",
        "seats": "-4",
        "people": "-1",
        "statusLabel": "-Reserved",
        "booking": "-13:45–15:15 · Thesis mtg",
        "status": "reserved",
        "floor": "-Library, floor 3"
      },
      {
        "room": "-Z.3.04c",
        "type": "-Group room",
        "seats": "-6",
        "people": "-1",
        "statusLabel": "-Free",
        "booking": "-Free all day",
        "status": "free",
        "floor": "-Library, floor 3"
      },
      {
        "room": "-Z.3.04a",
        "type": "-Group room",
        "seats": "-6",
        "people": "-1",
        "statusLabel": "-Free",
        "booking": "-16:00–17:00 · Seminar",
        "status": "free",
        "floor": "-Library, floor 3"
      },
      {
        "room": "-Z.3.01c",
        "type": "-Project area",
        "seats": "-12",
        "people": "-1",
        "statusLabel": "-Free",
        "booking": "-15:00–16:00 · Team mtg",
        "status": "free",
        "floor": "-Library, floor 3"
      },
      {
        "room": "-Z.3.02b",
        "type": "-Study room",
        "seats": "-4",
        "people": "-1",
        "statusLabel": "-Offline",
        "booking": "-1",
        "status": "offline",
        "floor": "-Library, floor 3"
      }
    ],
    "selected": {
      "id": "-Z.3.03",
      "type": "-Group room",
      "floor": "-Library, floor 3",
      "statusLabel": "-Ghost",
      "people": "-1",
      "releasesIn": "-12:40",
      "emptyMinutes": "-32"
    },
    "filters": {
      "buildings": [
        {
          "id": "B3",
          "name": "-Building B3",
          "floors": [
            -1,
            -2,
            -3
          ]
        },
        {
          "id": "Z",
          "name": "-Library (Z)",
          "floors": [
            -1,
            -2,
            -3
          ]
        }
      ],
      "defaultBuilding": "Z",
      "defaultFloor": -3
    }
  },
  "my-bookings": {
    "now": {
      "date": "-Thu 27 Nov",
      "time": "-13:27"
    },
    "today": [
      {
        "room": "-Z.3.03",
        "statusLabel": "-Ghost — empty",
        "time": "-13:00–14:30",
        "durationMinutes": "-90",
        "title": "-Workshop",
        "releasesInMinutes": "-10"
      },
      {
        "room": "-Z.3.04d",
        "statusLabel": "-Reserved",
        "time": "-14:00–15:30",
        "durationMinutes": "-90",
        "title": "-Study group",
        "startsInMinutes": "-33"
      },
      {
        "room": "-Z.3.01c",
        "statusLabel": "-Room free now",
        "time": "-16:30–17:30",
        "durationMinutes": "-60",
        "title": "-Team meeting"
      }
    ],
    "upcomingCount": "-1",
    "upcoming": [
      {
        "room": "-Z.3.04a",
        "statusLabel": "-Room free now",
        "date": "-Fri 28 Nov",
        "time": "-10:00–11:30",
        "durationMinutes": "-90",
        "title": "-Seminar prep"
      }
    ],
    "history": [
      {
        "room": "-Z.3.01a",
        "when": "-Fri 28 Nov · 14:00–15:00",
        "result": "-Cancelled by you · just now"
      },
      {
        "room": "-Z.3.01b",
        "when": "-Wed 26 Nov · 09:00–10:00",
        "result": "-Released automatically — room was empty for 45 min"
      }
    ],
    "toast": {
      "room": "-Z.3.01a",
      "when": "-Fri 28 Nov 14:00–15:00"
    },
    "selected": {
      "room": "-Z.3.03",
      "title": "-Workshop",
      "time": "-13:00–14:30",
      "statusLabel": "-Ghost",
      "people": "-1",
      "emptyMinutes": "-35",
      "releasesIn": "-10:00"
    }
  }
};
