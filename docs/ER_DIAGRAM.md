# Data model (ER diagram)

MongoDB collections and how they reference each other. Every relationship is an `ObjectId` reference
(solid line = required, dotted = optional / nullable). Field-level rules and indexes are in
[`DATABASE.md`](DATABASE.md).

![Flight Talk ER diagram](er-diagram.png)

<details><summary>Diagram source (Mermaid, renders on GitHub)</summary>

```mermaid
erDiagram
    USERS ||--o{ ROOM_MEMBERS : "is assigned"
    USERS ||--o{ FLIGHT_ROOMS : "creates"
    USERS ||--o{ MESSAGES : "sends"
    USERS ||--o{ REFRESH_TOKENS : "owns sessions"
    USERS ||--o{ NOTIFICATIONS : "receives"
    USERS ||--o{ AUDIT_LOGS : "performs"
    USERS ||--o{ ROOM_READS : "tracks reading"
    USERS |o--o{ ROOM_CHECKLIST_ITEMS : "completes"
    FLIGHT_ROOMS ||--o{ ROOM_MEMBERS : "has team"
    FLIGHT_ROOMS ||--o{ ROOM_CHECKLIST_ITEMS : "has snapshot of"
    FLIGHT_ROOMS ||--o{ MESSAGES : "contains"
    FLIGHT_ROOMS ||--o{ ROOM_READS : "read pointer"
    MESSAGES |o--o{ MESSAGES : "reply to (quoted copy)"
    MESSAGES ||--o{ ROOM_READS : "last read"
    CHECKLIST_TEMPLATES ||..o{ ROOM_CHECKLIST_ITEMS : "copied at room creation"

    USERS {
        ObjectId _id PK
        string name
        string employeeId UK
        string email UK
        string passwordHash "bcrypt, never returned"
        enum role "MANAGER | SUPERVISOR | STAFF"
        string department
        bool isActive
        int failedLoginAttempts "account-wide counter"
        date lockUntil "account-wide lock"
        bool mustChangePassword
        date passwordChangedAt
        date lastLoginAt
    }
    FLIGHT_ROOMS {
        ObjectId _id PK
        string flightNumber "e.g. SA849"
        string flightDate "YYYY-MM-DD"
        string origin
        string destination
        date scheduledDeparture
        enum status "ACTIVE | ARCHIVED"
        ObjectId createdBy FK
        ObjectId archivedBy FK
        date archivedAt
        date deletedAt "soft delete"
        date mediaPurgedAt
    }
    ROOM_MEMBERS {
        ObjectId _id PK
        ObjectId roomId FK
        ObjectId userId FK
        ObjectId assignedBy FK
        date assignedAt
        date removedAt "null = currently assigned"
    }
    CHECKLIST_TEMPLATES {
        ObjectId _id PK
        string label
        int sortOrder
        bool isActive
    }
    ROOM_CHECKLIST_ITEMS {
        ObjectId _id PK
        ObjectId roomId FK
        string label "snapshot"
        int sortOrder
        enum status "PENDING | DONE"
        ObjectId completedBy FK
        date completedAt
    }
    MESSAGES {
        ObjectId _id PK
        ObjectId roomId FK
        ObjectId senderId FK
        enum type "TEXT | VOICE | IMAGE"
        string body
        string audioPublicId "Cloudinary id, never a URL"
        string imagePublicId
        array mentions "userId + name"
        object replyTo "messageId + short preview"
        string clientId "makes retries idempotent"
    }
    ROOM_READS {
        ObjectId _id PK
        ObjectId roomId FK
        ObjectId userId FK
        ObjectId lastReadMessageId FK
    }
    NOTIFICATIONS {
        ObjectId _id PK
        ObjectId userId FK
        string type "ROOM_ASSIGNED | ROOM_REMOVED | ROOM_ARCHIVED | MENTIONED"
        object payload
        date readAt
    }
    AUDIT_LOGS {
        ObjectId _id PK
        ObjectId actorId FK
        string action "e.g. CHECKLIST_UNDONE"
        string entity
        ObjectId entityId
        object metadata
    }
    REFRESH_TOKENS {
        ObjectId _id PK
        ObjectId userId FK
        string familyId
        string tokenHash UK "SHA-256, raw token never stored"
        date expiresAt "TTL"
        date revokedAt
        ObjectId replacedBy FK
    }
    RATE_LIMITS {
        ObjectId _id PK
        string key UK "login:ip / login:id / login:lock / ..."
        int count
        date expiresAt "TTL"
    }
```

</details>

`RATE_LIMITS` has no relationships: its keys embed an IP address or user id as text, and documents
delete themselves when their window ends (TTL index).

## Key design decisions

| Decision | Why |
|---|---|
| Checklist items are **copied** into each room (`ROOM_CHECKLIST_ITEMS`) | Editing the template later never rewrites the record of a past flight. |
| Members are **soft-removed** (`removedAt`) | The history of who was assigned is kept; access checks only count `removedAt: null`. |
| Messages store the sender's `clientId` | A message resent after a network drop is saved once (unique partial index). |
| Voice/photo store a Cloudinary **public id**, not a URL | Media is private; every view goes through an access-checked, signed URL. |
| Rooms are **soft-deleted** (`deletedAt`) | A deleted archive can be recreated; media is purged later by the cron job. |
| `AUDIT_LOGS` is append-only | Every checklist correction, lock, reset and delete is attributable to a person. |
