const db = require("../config/db.js");

const ensureColumn = async (tableName, columnName, columnDef) => {
    try {
        const [rows] = await db.execute(`
            SELECT COLUMN_NAME
            FROM INFORMATION_SCHEMA.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = ?
              AND COLUMN_NAME = ?
        `, [tableName, columnName]);

        if (rows.length === 0) {
            await db.execute(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${columnDef}`);
        }
    } catch (err) {
        if (!err.message.includes("Duplicate column name")) {
            console.error(`[Attendance] Error ensuring column ${columnName} on ${tableName}:`, err.message);
        }
    }
};

const haversineDistanceMeters = (lat1, lon1, lat2, lon2) => {
    const toRad = (deg) => (deg * Math.PI) / 180;
    const R = 6371000;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
};

const safeParseJson = (val, fallback) => {
    if (val === null || val === undefined) return fallback;
    if (typeof val === "object") return val;
    try {
        return JSON.parse(val);
    } catch (_) {
        return fallback;
    }
};

const formatDateOnly = (d) => {
    const dt = d instanceof Date ? d : new Date(d);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, "0");
    const day = String(dt.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
};

const getLastDayOfMonthStr = (monthStr) => {
    const match = String(monthStr || "").match(/^(\d{4})-(\d{2})$/);
    if (!match) {
        const now = new Date();
        const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
        return formatDateOnly(last);
    }
    const y = parseInt(match[1], 10);
    const m = parseInt(match[2], 10);
    const last = new Date(y, m, 0);
    return formatDateOnly(last);
};

/**
 * Initialize Attendance & Shift Tables
 */
const initAttendanceTables = async () => {
    // 1. Work Schedules Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS work_schedules (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            name VARCHAR(100) NOT NULL,
            schedule_type ENUM('FIXED', 'FLEXIBLE', 'ROTATIONAL') NOT NULL DEFAULT 'FIXED',
            start_time TIME NOT NULL DEFAULT '09:00:00',
            end_time TIME NOT NULL DEFAULT '18:00:00',
            break_duration_minutes INT NOT NULL DEFAULT 60,
            grace_period_minutes INT NOT NULL DEFAULT 15,
            half_day_threshold_minutes INT NOT NULL DEFAULT 240,
            full_day_threshold_minutes INT NOT NULL DEFAULT 480,
            work_days JSON NOT NULL,
            timezone VARCHAR(50) NOT NULL DEFAULT 'UTC',
            is_default BOOLEAN NOT NULL DEFAULT FALSE,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_ws_tenant (organization_id, company_id, is_active)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. User Schedule Assignments Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS user_schedule_assignments (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            user_id INT NOT NULL,
            schedule_id INT NOT NULL,
            effective_from DATE NOT NULL,
            effective_to DATE NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_usa_user_eff (organization_id, user_id, effective_from),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (schedule_id) REFERENCES work_schedules(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Attendance Events Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS attendance_events (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            user_id INT NOT NULL,
            event_type ENUM('CLOCK_IN', 'BREAK_START', 'BREAK_END', 'CLOCK_OUT') NOT NULL,
            event_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            location_type ENUM('OFFICE', 'REMOTE', 'CLIENT_SITE') NOT NULL DEFAULT 'OFFICE',
            ip_address VARCHAR(45) NULL,
            device_info VARCHAR(255) NULL,
            latitude DECIMAL(10, 8) NULL,
            longitude DECIMAL(11, 8) NULL,
            location_consent BOOLEAN NOT NULL DEFAULT FALSE,
            geofence_status ENUM('NOT_CHECKED', 'WITHIN_RANGE', 'OUTSIDE_RANGE', 'EXEMPT') NOT NULL DEFAULT 'NOT_CHECKED',
            notes TEXT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_ae_tenant_user_time (organization_id, company_id, user_id, event_time),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await ensureColumn("attendance_events", "location_consent", "BOOLEAN NOT NULL DEFAULT FALSE");
    await ensureColumn("attendance_events", "geofence_status", "ENUM('NOT_CHECKED', 'WITHIN_RANGE', 'OUTSIDE_RANGE', 'EXEMPT') NOT NULL DEFAULT 'NOT_CHECKED'");

    // 4. Daily Attendance Summaries Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS attendance_daily_summaries (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            user_id INT NOT NULL,
            work_date DATE NOT NULL,
            schedule_id INT NULL,
            first_clock_in TIMESTAMP NULL,
            last_clock_out TIMESTAMP NULL,
            total_work_minutes INT NOT NULL DEFAULT 0,
            total_break_minutes INT NOT NULL DEFAULT 0,
            expected_work_minutes INT NOT NULL DEFAULT 480,
            status ENUM('PRESENT', 'LATE', 'HALF_DAY', 'ABSENT', 'ON_LEAVE', 'HOLIDAY', 'WEEKEND') NOT NULL DEFAULT 'ABSENT',
            late_minutes INT NOT NULL DEFAULT 0,
            early_exit_minutes INT NOT NULL DEFAULT 0,
            overtime_minutes INT NOT NULL DEFAULT 0,
            is_regularized BOOLEAN NOT NULL DEFAULT FALSE,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_ads_user_date (organization_id, user_id, work_date),
            INDEX idx_ads_tenant_date (organization_id, company_id, work_date, status),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (schedule_id) REFERENCES work_schedules(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 5. Attendance Adjustment Requests Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS attendance_adjustment_requests (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            user_id INT NOT NULL,
            work_date DATE NOT NULL,
            requested_clock_in TIME NOT NULL,
            requested_clock_out TIME NOT NULL,
            reason TEXT NOT NULL,
            status ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
            reviewer_id INT NULL,
            reviewed_at TIMESTAMP NULL,
            reviewer_comment TEXT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_aar_tenant_status (organization_id, company_id, status),
            INDEX idx_aar_user_date (user_id, work_date),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (reviewer_id) REFERENCES users(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 6. Company Holidays Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS attendance_holidays (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            holiday_date DATE NOT NULL,
            name VARCHAR(150) NOT NULL,
            holiday_type ENUM('PUBLIC', 'COMPANY', 'OPTIONAL') NOT NULL DEFAULT 'PUBLIC',
            description VARCHAR(255) NULL,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_ah_company_date (organization_id, company_id, holiday_date),
            INDEX idx_ah_date (company_id, holiday_date)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 7. Attendance Leave / Time-Off Requests Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS attendance_leave_requests (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            user_id INT NOT NULL,
            leave_type ENUM('ANNUAL', 'SICK', 'CASUAL', 'UNPAID', 'COMP_OFF') NOT NULL DEFAULT 'CASUAL',
            start_date DATE NOT NULL,
            end_date DATE NOT NULL,
            total_days DECIMAL(4,1) NOT NULL DEFAULT 1.0,
            reason TEXT NOT NULL,
            status ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
            reviewer_id INT NULL,
            reviewed_at TIMESTAMP NULL,
            reviewer_comment TEXT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_alr_tenant_status (organization_id, company_id, status),
            INDEX idx_alr_user_dates (user_id, start_date, end_date),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (reviewer_id) REFERENCES users(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 8. Attendance Policy & Disclosed Geofence Settings Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS attendance_policies (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            allowed_locations JSON NOT NULL,
            geofence_enabled BOOLEAN NOT NULL DEFAULT FALSE,
            enforce_geofence_for_office BOOLEAN NOT NULL DEFAULT FALSE,
            office_latitude DECIMAL(10, 8) NULL,
            office_longitude DECIMAL(11, 8) NULL,
            geofence_radius_meters INT NOT NULL DEFAULT 250,
            require_location_consent BOOLEAN NOT NULL DEFAULT TRUE,
            privacy_notice TEXT NULL,
            prevent_self_approval BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_ap_company (organization_id, company_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Seed default schedule if none exists
    const [existing] = await db.execute("SELECT id FROM work_schedules WHERE is_default = TRUE LIMIT 1");
    if (existing.length === 0) {
        await db.execute(`
            INSERT INTO work_schedules (
                organization_id, company_id, name, schedule_type,
                start_time, end_time, break_duration_minutes, grace_period_minutes,
                half_day_threshold_minutes, full_day_threshold_minutes, work_days, is_default, is_active
            ) VALUES (
                1, 1, 'Standard General Shift (09:00 - 18:00)', 'FIXED',
                '09:00:00', '18:00:00', 60, 15, 240, 480, '[1, 2, 3, 4, 5]', TRUE, TRUE
            )
        `);
        console.log("[Attendance] Seeded default work schedule.");
    }
};

/**
 * Get or initialize company attendance policy (including disclosed location/geofence settings)
 */
const getAttendancePolicy = async (organizationId = 1, companyId = 1) => {
    const [rows] = await db.execute(
        `SELECT * FROM attendance_policies WHERE organization_id = ? AND company_id = ? LIMIT 1`,
        [organizationId, companyId]
    );
    if (rows.length > 0) {
        const p = rows[0];
        return {
            ...p,
            allowed_locations: safeParseJson(p.allowed_locations, ["OFFICE", "REMOTE", "CLIENT_SITE"]),
            geofence_enabled: Boolean(p.geofence_enabled),
            enforce_geofence_for_office: Boolean(p.enforce_geofence_for_office),
            require_location_consent: Boolean(p.require_location_consent),
            prevent_self_approval: Boolean(p.prevent_self_approval)
        };
    }

    const defaultNotice = "When punching in/out, Interlink records your punch timestamp, selected work mode (Office/Remote/Client Site), and standard session audit metadata (IP & browser). Exact GPS coordinates are only checked at punch time with your explicit consent when office geofencing is enabled — continuous background tracking is disabled.";
    await db.execute(`
        INSERT IGNORE INTO attendance_policies (
            organization_id, company_id, allowed_locations, geofence_enabled,
            enforce_geofence_for_office, geofence_radius_meters, require_location_consent,
            privacy_notice, prevent_self_approval
        ) VALUES (?, ?, '["OFFICE", "REMOTE", "CLIENT_SITE"]', FALSE, FALSE, 250, TRUE, ?, TRUE)
    `, [organizationId, companyId, defaultNotice]);

    const [created] = await db.execute(
        `SELECT * FROM attendance_policies WHERE organization_id = ? AND company_id = ? LIMIT 1`,
        [organizationId, companyId]
    );
    const p = created[0];
    return {
        ...p,
        allowed_locations: safeParseJson(p.allowed_locations, ["OFFICE", "REMOTE", "CLIENT_SITE"]),
        geofence_enabled: Boolean(p.geofence_enabled),
        enforce_geofence_for_office: Boolean(p.enforce_geofence_for_office),
        require_location_consent: Boolean(p.require_location_consent),
        prevent_self_approval: Boolean(p.prevent_self_approval)
    };
};

const updateAttendancePolicy = async (organizationId, companyId, data) => {
    await getAttendancePolicy(organizationId, companyId);
    const allowedLocations = Array.isArray(data.allowed_locations) && data.allowed_locations.length > 0
        ? JSON.stringify(data.allowed_locations)
        : JSON.stringify(["OFFICE", "REMOTE", "CLIENT_SITE"]);

    const lat = data.office_latitude !== undefined && data.office_latitude !== "" && data.office_latitude !== null
        ? Number(data.office_latitude) : null;
    const lng = data.office_longitude !== undefined && data.office_longitude !== "" && data.office_longitude !== null
        ? Number(data.office_longitude) : null;
    const radius = Math.min(Math.max(parseInt(data.geofence_radius_meters, 10) || 250, 50), 10000);

    await db.execute(`
        UPDATE attendance_policies SET
            allowed_locations = ?,
            geofence_enabled = ?,
            enforce_geofence_for_office = ?,
            office_latitude = ?,
            office_longitude = ?,
            geofence_radius_meters = ?,
            require_location_consent = ?,
            privacy_notice = ?,
            prevent_self_approval = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE organization_id = ? AND company_id = ?
    `, [
        allowedLocations,
        data.geofence_enabled ? 1 : 0,
        data.enforce_geofence_for_office ? 1 : 0,
        Number.isFinite(lat) ? lat : null,
        Number.isFinite(lng) ? lng : null,
        radius,
        data.require_location_consent !== false ? 1 : 0,
        data.privacy_notice || null,
        data.prevent_self_approval !== false ? 1 : 0,
        organizationId,
        companyId
    ]);

    return getAttendancePolicy(organizationId, companyId);
};

/**
 * Get active schedule for a user (tenant-scoped assignment -> company default -> org default)
 */
const getUserSchedule = async (userId, organizationId, companyId) => {
    const [assigned] = await db.execute(`
        SELECT ws.*
        FROM user_schedule_assignments usa
        JOIN work_schedules ws ON ws.id = usa.schedule_id
        WHERE usa.user_id = ?
          AND ws.organization_id = ?
          AND (ws.company_id = ? OR ws.company_id = 1)
          AND usa.effective_from <= CURDATE()
          AND (usa.effective_to IS NULL OR usa.effective_to >= CURDATE())
          AND ws.is_active = TRUE
        ORDER BY (ws.company_id = ?) DESC, usa.effective_from DESC, usa.id DESC
        LIMIT 1
    `, [userId, organizationId, companyId, companyId]);

    if (assigned.length > 0) {
        return { ...assigned[0], work_days: safeParseJson(assigned[0].work_days, [1, 2, 3, 4, 5]) };
    }

    const [defaults] = await db.execute(`
        SELECT * FROM work_schedules
        WHERE (company_id = ? OR (organization_id = ? AND is_default = TRUE))
          AND is_active = TRUE
        ORDER BY (company_id = ?) DESC, is_default DESC, id ASC
        LIMIT 1
    `, [companyId, organizationId, companyId]);

    if (!defaults.length) return null;
    return { ...defaults[0], work_days: safeParseJson(defaults[0].work_days, [1, 2, 3, 4, 5]) };
};

/**
 * Record real-time attendance clock event with state-machine guard, transparent policy validation & summary math
 */
const recordAttendanceEvent = async (userId, organizationId, companyId, eventData) => {
    const {
        event_type,
        location_type = "OFFICE",
        latitude = null,
        longitude = null,
        location_consent = false,
        notes = null,
        ip_address = null,
        device_info = null
    } = eventData;

    const policy = await getAttendancePolicy(organizationId, companyId);

    // 1. Validate allowed work locations
    if (Array.isArray(policy.allowed_locations) && !policy.allowed_locations.includes(location_type)) {
        const err = new Error(`Work location '${location_type}' is not permitted by company attendance policy.`);
        err.statusCode = 400;
        throw err;
    }

    // 2. Enforce valid punch state transitions for today
    const [existingEvents] = await db.execute(`
        SELECT event_type, event_time
        FROM attendance_events
        WHERE user_id = ? AND DATE(event_time) = CURDATE()
        ORDER BY event_time ASC, id ASC
    `, [userId]);

    let currentState = "CLOCKED_OUT";
    if (existingEvents.length > 0) {
        const lastType = existingEvents[existingEvents.length - 1].event_type;
        if (lastType === "CLOCK_IN" || lastType === "BREAK_END") currentState = "CLOCKED_IN";
        else if (lastType === "BREAK_START") currentState = "ON_BREAK";
        else currentState = "CLOCKED_OUT";
    }

    if (currentState === "CLOCKED_OUT" && event_type !== "CLOCK_IN") {
        const err = new Error("You must clock in before recording break or clock-out events.");
        err.statusCode = 400;
        throw err;
    }
    if (currentState === "CLOCKED_IN" && (event_type === "CLOCK_IN" || event_type === "BREAK_END")) {
        const err = new Error(event_type === "CLOCK_IN" ? "You are already clocked in." : "You are not currently on a break.");
        err.statusCode = 400;
        throw err;
    }
    if (currentState === "ON_BREAK" && (event_type === "CLOCK_IN" || event_type === "BREAK_START")) {
        const err = new Error(event_type === "BREAK_START" ? "You are already on a break." : "End your break or clock out first.");
        err.statusCode = 400;
        throw err;
    }

    // 3. Disclosed Location / Geofencing Check (NO covert capture)
    let geofenceStatus = "NOT_CHECKED";
    let storedLat = null;
    let storedLng = null;

    if (location_consent && latitude !== null && longitude !== null && Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude))) {
        storedLat = Number(latitude);
        storedLng = Number(longitude);
    }

    if (policy.geofence_enabled && location_type === "OFFICE") {
        if (policy.require_location_consent && !location_consent && policy.enforce_geofence_for_office) {
            const err = new Error("Location consent is required for Office clock-in under workspace geofence policy.");
            err.statusCode = 400;
            throw err;
        }
        if (storedLat !== null && storedLng !== null && policy.office_latitude !== null && policy.office_longitude !== null) {
            const distMeters = haversineDistanceMeters(
                storedLat,
                storedLng,
                Number(policy.office_latitude),
                Number(policy.office_longitude)
            );
            geofenceStatus = distMeters <= Number(policy.geofence_radius_meters || 250) ? "WITHIN_RANGE" : "OUTSIDE_RANGE";
            if (geofenceStatus === "OUTSIDE_RANGE" && policy.enforce_geofence_for_office && event_type === "CLOCK_IN") {
                const err = new Error(`Clock-in blocked: you are ${distMeters}m away from the configured office (limit: ${policy.geofence_radius_meters}m).`);
                err.statusCode = 400;
                throw err;
            }
        } else if (policy.enforce_geofence_for_office && event_type === "CLOCK_IN") {
            const err = new Error("GPS coordinates are required to verify office geofence radius.");
            err.statusCode = 400;
            throw err;
        }
    } else if (location_type !== "OFFICE") {
        geofenceStatus = "EXEMPT";
    }

    // 4. Insert raw attendance event
    const [res] = await db.execute(`
        INSERT INTO attendance_events (
            organization_id, company_id, user_id, event_type,
            location_type, latitude, longitude, location_consent, geofence_status,
            notes, ip_address, device_info
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
        organizationId, companyId, userId, event_type,
        location_type, storedLat, storedLng, location_consent ? 1 : 0, geofenceStatus,
        notes, ip_address, device_info ? String(device_info).slice(0, 255) : null
    ]);

    const eventId = res.insertId;

    // 5. Recalculate today's summary accurately
    const schedule = await getUserSchedule(userId, organizationId, companyId);
    const scheduleId = schedule ? schedule.id : null;
    const scheduleType = schedule ? schedule.schedule_type : "FIXED";
    const graceMinutes = schedule ? Number(schedule.grace_period_minutes || 15) : 15;
    const scheduleStartTime = schedule ? schedule.start_time : "09:00:00";
    const scheduleEndTime = schedule ? schedule.end_time : "18:00:00";
    const halfDayThreshold = schedule ? Number(schedule.half_day_threshold_minutes || 240) : 240;
    const fullDayThreshold = schedule ? Number(schedule.full_day_threshold_minutes || 480) : 480;

    const [events] = await db.execute(`
        SELECT event_type, event_time
        FROM attendance_events
        WHERE user_id = ? AND DATE(event_time) = CURDATE()
        ORDER BY event_time ASC, id ASC
    `, [userId]);

    let firstClockIn = null;
    let lastClockOut = null;
    let totalWorkSeconds = 0;
    let totalBreakSeconds = 0;
    let currentClockInTime = null;
    let currentBreakStartTime = null;

    events.forEach((ev) => {
        const t = new Date(ev.event_time).getTime();
        if (ev.event_type === "CLOCK_IN") {
            if (!firstClockIn) firstClockIn = ev.event_time;
            currentClockInTime = t;
            lastClockOut = null; // Reset if user re-clocked in later same day
        } else if (ev.event_type === "BREAK_START") {
            if (currentClockInTime) {
                totalWorkSeconds += (t - currentClockInTime) / 1000;
                currentClockInTime = null;
            }
            currentBreakStartTime = t;
        } else if (ev.event_type === "BREAK_END") {
            if (currentBreakStartTime) {
                totalBreakSeconds += (t - currentBreakStartTime) / 1000;
                currentBreakStartTime = null;
            }
            currentClockInTime = t;
        } else if (ev.event_type === "CLOCK_OUT") {
            if (currentClockInTime) {
                totalWorkSeconds += (t - currentClockInTime) / 1000;
                currentClockInTime = null;
            } else if (currentBreakStartTime) {
                totalBreakSeconds += (t - currentBreakStartTime) / 1000;
                currentBreakStartTime = null;
            }
            lastClockOut = ev.event_time;
        }
    });

    if (currentClockInTime) {
        totalWorkSeconds += Math.max(0, (Date.now() - currentClockInTime) / 1000);
    }

    const totalWorkMinutes = Math.max(0, Math.round(totalWorkSeconds / 60));
    const totalBreakMinutes = Math.max(0, Math.round(totalBreakSeconds / 60));

    let status = "PRESENT";
    let lateMinutes = 0;
    let earlyExitMinutes = 0;
    const overtimeMinutes = Math.max(0, totalWorkMinutes - fullDayThreshold);

    if (firstClockIn && scheduleStartTime && scheduleType !== "FLEXIBLE") {
        const firstTime = new Date(firstClockIn);
        const [schH, schM] = scheduleStartTime.split(":").map(Number);
        const expectedClockIn = new Date(firstTime);
        expectedClockIn.setHours(schH, schM, 0, 0);

        const diffMinutes = Math.round((firstTime.getTime() - expectedClockIn.getTime()) / (60 * 1000));
        if (diffMinutes > graceMinutes) {
            status = "LATE";
            lateMinutes = diffMinutes;
        }
    }

    if (lastClockOut && scheduleEndTime && scheduleType !== "FLEXIBLE") {
        const lastTime = new Date(lastClockOut);
        const [endH, endM] = scheduleEndTime.split(":").map(Number);
        const expectedClockOut = new Date(lastTime);
        expectedClockOut.setHours(endH, endM, 0, 0);
        const shortBy = Math.round((expectedClockOut.getTime() - lastTime.getTime()) / (60 * 1000));
        if (shortBy > 0) {
            earlyExitMinutes = shortBy;
        }
    }

    if (lastClockOut && totalWorkMinutes > 0 && totalWorkMinutes < halfDayThreshold) {
        status = "HALF_DAY";
    }

    await db.execute(`
        INSERT INTO attendance_daily_summaries (
            organization_id, company_id, user_id, work_date, schedule_id,
            first_clock_in, last_clock_out, total_work_minutes, total_break_minutes,
            expected_work_minutes, status, late_minutes, early_exit_minutes, overtime_minutes
        ) VALUES (
            ?, ?, ?, CURDATE(), ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?, ?
        )
        ON DUPLICATE KEY UPDATE
            schedule_id = VALUES(schedule_id),
            first_clock_in = VALUES(first_clock_in),
            last_clock_out = VALUES(last_clock_out),
            total_work_minutes = VALUES(total_work_minutes),
            total_break_minutes = VALUES(total_break_minutes),
            expected_work_minutes = VALUES(expected_work_minutes),
            status = VALUES(status),
            late_minutes = VALUES(late_minutes),
            early_exit_minutes = VALUES(early_exit_minutes),
            overtime_minutes = VALUES(overtime_minutes),
            updated_at = CURRENT_TIMESTAMP
    `, [
        organizationId, companyId, userId, scheduleId,
        firstClockIn, lastClockOut, totalWorkMinutes, totalBreakMinutes,
        fullDayThreshold, status, lateMinutes, earlyExitMinutes, overtimeMinutes
    ]);

    return { eventId, status, totalWorkMinutes, totalBreakMinutes, lateMinutes, earlyExitMinutes, overtimeMinutes, geofenceStatus };
};

/**
 * Get current user's today attendance status, active timer, policy & holiday status
 */
const getTodayAttendance = async (userId, organizationId, companyId) => {
    const [schedule, policy] = await Promise.all([
        getUserSchedule(userId, organizationId, companyId),
        getAttendancePolicy(organizationId, companyId)
    ]);

    const [events] = await db.execute(`
        SELECT id, event_type, event_time, location_type, location_consent, geofence_status, notes
        FROM attendance_events
        WHERE user_id = ? AND DATE(event_time) = CURDATE()
        ORDER BY event_time ASC, id ASC
    `, [userId]);

    const [summaryRows] = await db.execute(`
        SELECT * FROM attendance_daily_summaries
        WHERE user_id = ? AND work_date = CURDATE()
    `, [userId]);

    const [holidayRows] = await db.execute(`
        SELECT id, name, holiday_type FROM attendance_holidays
        WHERE organization_id = ? AND company_id = ? AND holiday_date = CURDATE() AND is_active = TRUE
        LIMIT 1
    `, [organizationId, companyId]);

    const summary = summaryRows[0] || null;
    let activeState = "CLOCKED_OUT";
    let lastClockInTimestamp = null;
    let lastBreakStartTimestamp = null;
    let accumulatedWorkBeforeCurrentSessionSec = 0;

    if (events.length > 0) {
        let openStart = null;
        events.forEach((ev) => {
            const t = new Date(ev.event_time).getTime();
            if (ev.event_type === "CLOCK_IN" || ev.event_type === "BREAK_END") {
                openStart = t;
            } else if ((ev.event_type === "BREAK_START" || ev.event_type === "CLOCK_OUT") && openStart) {
                accumulatedWorkBeforeCurrentSessionSec += Math.max(0, Math.floor((t - openStart) / 1000));
                openStart = null;
            }
        });

        const lastEv = events[events.length - 1];
        if (lastEv.event_type === "CLOCK_IN" || lastEv.event_type === "BREAK_END") {
            activeState = "CLOCKED_IN";
            lastClockInTimestamp = lastEv.event_time;
        } else if (lastEv.event_type === "BREAK_START") {
            activeState = "ON_BREAK";
            lastBreakStartTimestamp = lastEv.event_time;
        } else {
            activeState = "CLOCKED_OUT";
        }
    }

    return {
        schedule,
        policy,
        todayHoliday: holidayRows[0] || null,
        events,
        summary,
        activeState,
        lastClockInTimestamp,
        lastBreakStartTimestamp,
        accumulatedWorkSeconds: accumulatedWorkBeforeCurrentSessionSec
    };
};

/**
 * Get monthly attendance history, full color-coded calendar grid, holidays, leaves & own adjustment requests
 */
const getAttendanceHistory = async (userId, organizationId, companyId, monthStr) => {
    const targetMonth = /^\d{4}-\d{2}$/.test(String(monthStr || ""))
        ? monthStr
        : new Date().toISOString().slice(0, 7);
    const startDate = `${targetMonth}-01`;
    const endDate = getLastDayOfMonthStr(targetMonth);

    const [rows] = await db.execute(`
        SELECT
            ads.*,
            ws.name AS schedule_name,
            ws.start_time AS scheduled_start,
            ws.end_time AS scheduled_end
        FROM attendance_daily_summaries ads
        LEFT JOIN work_schedules ws ON ws.id = ads.schedule_id
        WHERE ads.user_id = ?
          AND ads.work_date BETWEEN ? AND ?
        ORDER BY ads.work_date DESC
    `, [userId, startDate, endDate]);

    const [holidays] = await db.execute(`
        SELECT id, holiday_date, name, holiday_type, description
        FROM attendance_holidays
        WHERE organization_id = ? AND (company_id = ? OR company_id = 1)
          AND is_active = TRUE
          AND holiday_date BETWEEN ? AND ?
        ORDER BY holiday_date ASC
    `, [organizationId, companyId, startDate, endDate]);

    const [approvedLeaves] = await db.execute(`
        SELECT id, leave_type, start_date, end_date, total_days, reason, status
        FROM attendance_leave_requests
        WHERE user_id = ? AND status = 'APPROVED'
          AND start_date <= ? AND end_date >= ?
    `, [userId, endDate, startDate]);

    const [myAdjustments] = await db.execute(`
        SELECT aar.*, rev.name AS reviewer_name
        FROM attendance_adjustment_requests aar
        LEFT JOIN users rev ON rev.id = aar.reviewer_id
        WHERE aar.user_id = ? AND aar.organization_id = ?
        ORDER BY aar.created_at DESC
        LIMIT 50
    `, [userId, organizationId]);

    const schedule = await getUserSchedule(userId, organizationId, companyId);
    const workDays = Array.isArray(schedule?.work_days) ? schedule.work_days.map(Number) : [1, 2, 3, 4, 5];

    const summaryByDate = new Map();
    rows.forEach((r) => {
        summaryByDate.set(formatDateOnly(r.work_date), r);
    });

    const holidayByDate = new Map();
    holidays.forEach((h) => {
        holidayByDate.set(formatDateOnly(h.holiday_date), h);
    });

    const leaveByDate = new Map();
    approvedLeaves.forEach((lv) => {
        const cur = new Date(lv.start_date);
        const last = new Date(lv.end_date);
        while (cur <= last) {
            leaveByDate.set(formatDateOnly(cur), lv);
            cur.setDate(cur.getDate() + 1);
        }
    });

    const [yNum, mNum] = targetMonth.split("-").map(Number);
    const daysInMonth = new Date(yNum, mNum, 0).getDate();
    const todayStr = formatDateOnly(new Date());

    const calendarDays = [];
    let presentCount = 0;
    let lateCount = 0;
    let halfDayCount = 0;
    let absentCount = 0;
    let leaveCount = 0;
    let holidayCount = 0;
    let totalWorkMinutes = 0;
    let totalOvertimeMinutes = 0;

    for (let d = 1; d <= daysInMonth; d++) {
        const dt = new Date(yNum, mNum - 1, d);
        const dateStr = formatDateOnly(dt);
        // Convert JS getDay() (0=Sun..6=Sat) -> ISO weekday (1=Mon..7=Sun)
        const isoDay = dt.getDay() === 0 ? 7 : dt.getDay();
        const isWorkDay = workDays.includes(isoDay);

        const rec = summaryByDate.get(dateStr) || null;
        const hol = holidayByDate.get(dateStr) || null;
        const lv = leaveByDate.get(dateStr) || null;

        let dayStatus = "UPCOMING";
        if (rec) {
            dayStatus = rec.status;
            totalWorkMinutes += Number(rec.total_work_minutes || 0);
            totalOvertimeMinutes += Number(rec.overtime_minutes || 0);
            if (rec.status === "PRESENT") presentCount++;
            else if (rec.status === "LATE") { presentCount++; lateCount++; }
            else if (rec.status === "HALF_DAY") halfDayCount++;
            else if (rec.status === "ON_LEAVE") leaveCount++;
            else if (rec.status === "HOLIDAY") holidayCount++;
            else if (rec.status === "ABSENT" && dateStr < todayStr) absentCount++;
        } else if (hol) {
            dayStatus = "HOLIDAY";
            holidayCount++;
        } else if (lv) {
            dayStatus = "ON_LEAVE";
            leaveCount++;
        } else if (!isWorkDay) {
            dayStatus = "WEEKEND";
        } else if (dateStr < todayStr) {
            dayStatus = "ABSENT";
            absentCount++;
        }

        calendarDays.push({
            date: dateStr,
            day: d,
            isoDay,
            status: dayStatus,
            holidayName: hol?.name || null,
            leaveType: lv?.leave_type || null,
            summary: rec
        });
    }

    const workedDays = presentCount + halfDayCount;
    const averageDailyMinutes = workedDays > 0 ? Math.round(totalWorkMinutes / workedDays) : 0;

    return {
        month: targetMonth,
        records: rows,
        calendarDays,
        holidays,
        myAdjustments,
        stats: {
            totalDays: rows.length,
            presentCount,
            lateCount,
            halfDayCount,
            absentCount,
            leaveCount,
            holidayCount,
            totalWorkHours: (totalWorkMinutes / 60).toFixed(1),
            overtimeHours: (totalOvertimeMinutes / 60).toFixed(1),
            averageDailyHours: (averageDailyMinutes / 60).toFixed(1)
        }
    };
};

/**
 * Submit Attendance Adjustment / Correction Request
 */
const requestAttendanceAdjustment = async (userId, organizationId, companyId, data) => {
    const { work_date, requested_clock_in, requested_clock_out, reason } = data;

    const [inH, inM] = String(requested_clock_in).split(":").map(Number);
    const [outH, outM] = String(requested_clock_out).split(":").map(Number);
    if (isNaN(inH) || isNaN(inM) || isNaN(outH) || isNaN(outM) || (outH * 60 + outM) <= (inH * 60 + inM)) {
        const err = new Error("Requested clock-out time must be after requested clock-in time.");
        err.statusCode = 400;
        throw err;
    }

    const [dup] = await db.execute(
        `SELECT id FROM attendance_adjustment_requests WHERE user_id = ? AND work_date = ? AND status = 'PENDING' LIMIT 1`,
        [userId, work_date]
    );
    if (dup.length > 0) {
        const err = new Error("You already have a pending correction request for this date.");
        err.statusCode = 400;
        throw err;
    }

    const [res] = await db.execute(`
        INSERT INTO attendance_adjustment_requests (
            organization_id, company_id, user_id, work_date,
            requested_clock_in, requested_clock_out, reason, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING')
    `, [organizationId, companyId, userId, work_date, requested_clock_in, requested_clock_out, reason]);

    return res.insertId;
};

/**
 * Get Attendance Adjustment Requests (strictly scoped by manager authorization)
 */
const getAttendanceAdjustments = async (userId, organizationId, companyId, isManager = false, statusFilter = null) => {
    let query = `
        SELECT
            aar.*,
            u.name AS user_name,
            u.email AS user_email,
            dept.department_name,
            rev.name AS reviewer_name
        FROM attendance_adjustment_requests aar
        JOIN users u ON u.id = aar.user_id
        LEFT JOIN departments dept ON dept.id = u.department_id
        LEFT JOIN users rev ON rev.id = aar.reviewer_id
        WHERE aar.organization_id = ?
    `;
    const params = [organizationId];

    if (!isManager) {
        query += ` AND aar.user_id = ?`;
        params.push(userId);
    } else {
        query += ` AND (aar.company_id = ? OR ? = 1)`;
        params.push(companyId, companyId);
    }

    if (statusFilter && statusFilter !== "ALL") {
        query += ` AND aar.status = ?`;
        params.push(statusFilter);
    }

    query += ` ORDER BY aar.created_at DESC`;

    const [rows] = await db.execute(query, params);
    return rows;
};

/**
 * Review Attendance Adjustment Request (enforces separation of duties, pending-only guard, and full summary update)
 */
const reviewAttendanceAdjustment = async (requestId, reviewerId, organizationId, companyId, { status, reviewer_comment }) => {
    const [reqRows] = await db.execute(
        `SELECT * FROM attendance_adjustment_requests WHERE id = ? AND organization_id = ?`,
        [requestId, organizationId]
    );

    if (reqRows.length === 0) {
        const err = new Error("Attendance adjustment request not found.");
        err.statusCode = 404;
        throw err;
    }
    const adj = reqRows[0];

    if (adj.status !== "PENDING") {
        const err = new Error(`Request has already been ${adj.status.toLowerCase()}.`);
        err.statusCode = 400;
        throw err;
    }

    const policy = await getAttendancePolicy(organizationId, adj.company_id || companyId);
    if (policy.prevent_self_approval && Number(adj.user_id) === Number(reviewerId)) {
        const err = new Error("Separation of duties: you cannot approve or reject your own attendance correction request.");
        err.statusCode = 403;
        throw err;
    }

    await db.execute(`
        UPDATE attendance_adjustment_requests
        SET status = ?, reviewer_id = ?, reviewed_at = CURRENT_TIMESTAMP, reviewer_comment = ?
        WHERE id = ?
    `, [status, reviewerId, reviewer_comment || null, requestId]);

    if (status === "APPROVED") {
        const schedule = await getUserSchedule(adj.user_id, organizationId, adj.company_id || companyId);
        const shiftBreak = schedule ? Number(schedule.break_duration_minutes || 60) : 60;
        const halfDayThreshold = schedule ? Number(schedule.half_day_threshold_minutes || 240) : 240;
        const fullDayThreshold = schedule ? Number(schedule.full_day_threshold_minutes || 480) : 480;

        const [inH, inM] = String(adj.requested_clock_in).split(":").map(Number);
        const [outH, outM] = String(adj.requested_clock_out).split(":").map(Number);
        const rawMinutes = Math.max(0, (outH * 60 + outM) - (inH * 60 + inM));
        const appliedBreak = rawMinutes > (halfDayThreshold + shiftBreak) ? shiftBreak : 0;
        const durationMinutes = Math.max(0, rawMinutes - appliedBreak);
        const finalStatus = durationMinutes < halfDayThreshold ? "HALF_DAY" : "PRESENT";
        const overtimeMinutes = Math.max(0, durationMinutes - fullDayThreshold);

        const dateOnly = formatDateOnly(adj.work_date);

        await db.execute(`
            INSERT INTO attendance_daily_summaries (
                organization_id, company_id, user_id, work_date, schedule_id,
                first_clock_in, last_clock_out, total_work_minutes, total_break_minutes,
                expected_work_minutes, status, late_minutes, early_exit_minutes, overtime_minutes, is_regularized
            ) VALUES (
                ?, ?, ?, ?, ?,
                CONCAT(?, ' ', ?), CONCAT(?, ' ', ?), ?, ?,
                ?, ?, 0, 0, ?, TRUE
            )
            ON DUPLICATE KEY UPDATE
                schedule_id = VALUES(schedule_id),
                first_clock_in = VALUES(first_clock_in),
                last_clock_out = VALUES(last_clock_out),
                total_work_minutes = VALUES(total_work_minutes),
                total_break_minutes = VALUES(total_break_minutes),
                expected_work_minutes = VALUES(expected_work_minutes),
                status = VALUES(status),
                late_minutes = 0,
                early_exit_minutes = 0,
                overtime_minutes = VALUES(overtime_minutes),
                is_regularized = TRUE,
                updated_at = CURRENT_TIMESTAMP
        `, [
            organizationId, adj.company_id || companyId, adj.user_id, dateOnly, schedule ? schedule.id : null,
            dateOnly, adj.requested_clock_in, dateOnly, adj.requested_clock_out, durationMinutes, appliedBreak,
            fullDayThreshold, finalStatus, overtimeMinutes
        ]);
    }

    return true;
};

/**
 * Team Attendance Board (Manager View — fixes u.active -> u.is_active bug)
 */
const getTeamAttendanceBoard = async (organizationId, companyId, departmentId = null) => {
    let query = `
        SELECT
            u.id AS user_id,
            u.name,
            u.email,
            u.role,
            dept.department_name,
            ads.status AS today_status,
            ads.first_clock_in,
            ads.last_clock_out,
            ads.total_work_minutes,
            ads.total_break_minutes,
            ads.late_minutes,
            ads.overtime_minutes,
            ws.name AS schedule_name,
            (
                SELECT event_type
                FROM attendance_events ae
                WHERE ae.user_id = u.id AND DATE(ae.event_time) = CURDATE()
                ORDER BY ae.event_time DESC, ae.id DESC LIMIT 1
            ) AS live_event_type,
            (
                SELECT location_type
                FROM attendance_events ae
                WHERE ae.user_id = u.id AND DATE(ae.event_time) = CURDATE()
                ORDER BY ae.event_time DESC, ae.id DESC LIMIT 1
            ) AS location_type,
            (
                SELECT geofence_status
                FROM attendance_events ae
                WHERE ae.user_id = u.id AND DATE(ae.event_time) = CURDATE()
                ORDER BY ae.event_time DESC, ae.id DESC LIMIT 1
            ) AS geofence_status
        FROM users u
        LEFT JOIN departments dept ON dept.id = u.department_id
        LEFT JOIN attendance_daily_summaries ads ON ads.user_id = u.id AND ads.work_date = CURDATE()
        LEFT JOIN work_schedules ws ON ws.id = COALESCE(
            ads.schedule_id,
            (
                SELECT usa.schedule_id FROM user_schedule_assignments usa
                WHERE usa.user_id = u.id
                  AND usa.effective_from <= CURDATE()
                  AND (usa.effective_to IS NULL OR usa.effective_to >= CURDATE())
                ORDER BY usa.effective_from DESC LIMIT 1
            )
        )
        WHERE u.is_active = TRUE
          AND (u.company_id = ? OR ? = 1)
    `;
    const params = [companyId, companyId];

    if (departmentId) {
        query += ` AND u.department_id = ?`;
        params.push(departmentId);
    }

    query += ` ORDER BY u.name ASC`;

    const [rows] = await db.execute(query, params);

    return rows.map((r) => {
        let liveStatus = "NOT_ARRIVED";
        if (r.live_event_type === "CLOCK_IN" || r.live_event_type === "BREAK_END") {
            liveStatus = "CLOCKED_IN";
        } else if (r.live_event_type === "BREAK_START") {
            liveStatus = "ON_BREAK";
        } else if (r.live_event_type === "CLOCK_OUT") {
            liveStatus = "CLOCKED_OUT";
        }

        return {
            ...r,
            liveStatus,
            totalWorkHours: ((r.total_work_minutes || 0) / 60).toFixed(1)
        };
    });
};

/**
 * Work Schedules & Shifts CRUD + User Assignments
 */
const getWorkSchedules = async (organizationId, companyId) => {
    const [rows] = await db.execute(`
        SELECT ws.*,
            (
                SELECT COUNT(DISTINCT usa.user_id)
                FROM user_schedule_assignments usa
                WHERE usa.schedule_id = ws.id
                  AND usa.effective_from <= CURDATE()
                  AND (usa.effective_to IS NULL OR usa.effective_to >= CURDATE())
            ) AS assigned_user_count
        FROM work_schedules ws
        WHERE (ws.company_id = ? OR ws.organization_id = ? OR ws.is_default = TRUE)
          AND ws.is_active = TRUE
        ORDER BY (ws.company_id = ?) DESC, ws.is_default DESC, ws.name ASC
    `, [companyId, organizationId, companyId]);

    return rows.map((r) => ({ ...r, work_days: safeParseJson(r.work_days, [1, 2, 3, 4, 5]) }));
};

const createWorkSchedule = async (organizationId, companyId, data) => {
    const {
        name,
        schedule_type = "FIXED",
        start_time = "09:00:00",
        end_time = "18:00:00",
        break_duration_minutes = 60,
        grace_period_minutes = 15,
        half_day_threshold_minutes = 240,
        full_day_threshold_minutes = 480,
        work_days = [1, 2, 3, 4, 5],
        timezone = "UTC",
        is_default = false
    } = data;

    if (!name || !String(name).trim()) {
        const err = new Error("Shift name is required.");
        err.statusCode = 400;
        throw err;
    }

    if (is_default) {
        await db.execute(
            `UPDATE work_schedules SET is_default = FALSE WHERE organization_id = ? AND company_id = ?`,
            [organizationId, companyId]
        );
    }

    const [res] = await db.execute(`
        INSERT INTO work_schedules (
            organization_id, company_id, name, schedule_type,
            start_time, end_time, break_duration_minutes, grace_period_minutes,
            half_day_threshold_minutes, full_day_threshold_minutes, work_days, timezone, is_default, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE)
    `, [
        organizationId, companyId, String(name).trim(), schedule_type,
        start_time, end_time, Number(break_duration_minutes), Number(grace_period_minutes),
        Number(half_day_threshold_minutes), Number(full_day_threshold_minutes),
        JSON.stringify(Array.isArray(work_days) && work_days.length > 0 ? work_days : [1, 2, 3, 4, 5]),
        timezone, is_default ? 1 : 0
    ]);

    const [created] = await db.execute(`SELECT * FROM work_schedules WHERE id = ?`, [res.insertId]);
    return { ...created[0], work_days: safeParseJson(created[0].work_days, [1, 2, 3, 4, 5]) };
};

const updateWorkSchedule = async (scheduleId, organizationId, companyId, data) => {
    const [existing] = await db.execute(
        `SELECT * FROM work_schedules WHERE id = ? AND organization_id = ?`,
        [scheduleId, organizationId]
    );
    if (!existing.length) {
        const err = new Error("Work schedule not found.");
        err.statusCode = 404;
        throw err;
    }
    const curr = existing[0];

    if (data.is_default) {
        await db.execute(
            `UPDATE work_schedules SET is_default = FALSE WHERE organization_id = ? AND company_id = ?`,
            [organizationId, curr.company_id]
        );
    }

    const nextWorkDays = data.work_days !== undefined
        ? JSON.stringify(data.work_days)
        : (typeof curr.work_days === "string" ? curr.work_days : JSON.stringify(curr.work_days || [1, 2, 3, 4, 5]));

    await db.execute(`
        UPDATE work_schedules SET
            name = ?,
            schedule_type = ?,
            start_time = ?,
            end_time = ?,
            break_duration_minutes = ?,
            grace_period_minutes = ?,
            half_day_threshold_minutes = ?,
            full_day_threshold_minutes = ?,
            work_days = ?,
            timezone = ?,
            is_default = ?
        WHERE id = ?
    `, [
        data.name !== undefined ? String(data.name).trim() : curr.name,
        data.schedule_type ?? curr.schedule_type,
        data.start_time ?? curr.start_time,
        data.end_time ?? curr.end_time,
        data.break_duration_minutes !== undefined ? Number(data.break_duration_minutes) : curr.break_duration_minutes,
        data.grace_period_minutes !== undefined ? Number(data.grace_period_minutes) : curr.grace_period_minutes,
        data.half_day_threshold_minutes !== undefined ? Number(data.half_day_threshold_minutes) : curr.half_day_threshold_minutes,
        data.full_day_threshold_minutes !== undefined ? Number(data.full_day_threshold_minutes) : curr.full_day_threshold_minutes,
        nextWorkDays,
        data.timezone ?? curr.timezone,
        data.is_default !== undefined ? (data.is_default ? 1 : 0) : curr.is_default,
        scheduleId
    ]);

    const [updated] = await db.execute(`SELECT * FROM work_schedules WHERE id = ?`, [scheduleId]);
    return { ...updated[0], work_days: safeParseJson(updated[0].work_days, [1, 2, 3, 4, 5]) };
};

const deleteWorkSchedule = async (scheduleId, organizationId) => {
    const [rows] = await db.execute(
        `SELECT * FROM work_schedules WHERE id = ? AND organization_id = ? AND is_active = TRUE`,
        [scheduleId, organizationId]
    );
    if (!rows.length) {
        const err = new Error("Work schedule not found.");
        err.statusCode = 404;
        throw err;
    }
    if (rows[0].is_default) {
        const err = new Error("Cannot delete the default work schedule. Set another shift as default first.");
        err.statusCode = 400;
        throw err;
    }

    await db.execute(`UPDATE work_schedules SET is_active = FALSE WHERE id = ?`, [scheduleId]);
    return true;
};

const getScheduleAssignments = async (organizationId, companyId, scheduleId = null) => {
    let query = `
        SELECT
            usa.*,
            u.name AS user_name,
            u.email AS user_email,
            dept.department_name,
            ws.name AS schedule_name,
            ws.start_time,
            ws.end_time
        FROM user_schedule_assignments usa
        JOIN users u ON u.id = usa.user_id
        LEFT JOIN departments dept ON dept.id = u.department_id
        JOIN work_schedules ws ON ws.id = usa.schedule_id
        WHERE usa.organization_id = ?
          AND (usa.company_id = ? OR ? = 1)
          AND ws.is_active = TRUE
    `;
    const params = [organizationId, companyId, companyId];

    if (scheduleId) {
        query += ` AND usa.schedule_id = ?`;
        params.push(parseInt(scheduleId, 10));
    }

    query += ` ORDER BY usa.effective_from DESC, u.name ASC`;
    const [rows] = await db.execute(query, params);
    return rows;
};

const assignUserSchedule = async (organizationId, companyId, { user_id, department_id, schedule_id, effective_from, effective_to = null }) => {
    const effFrom = effective_from || formatDateOnly(new Date());
    let targetUserIds = [];

    if (user_id) {
        targetUserIds = [parseInt(user_id, 10)];
    } else if (department_id) {
        const [deptUsers] = await db.execute(
            `SELECT id FROM users WHERE department_id = ? AND is_active = TRUE AND (company_id = ? OR ? = 1)`,
            [parseInt(department_id, 10), companyId, companyId]
        );
        targetUserIds = deptUsers.map((u) => u.id);
    }

    if (targetUserIds.length === 0) {
        const err = new Error("No target employees selected for shift assignment.");
        err.statusCode = 400;
        throw err;
    }

    const [sch] = await db.execute(
        `SELECT id FROM work_schedules WHERE id = ? AND organization_id = ? AND is_active = TRUE`,
        [parseInt(schedule_id, 10), organizationId]
    );
    if (!sch.length) {
        const err = new Error("Selected work schedule not found or inactive.");
        err.statusCode = 404;
        throw err;
    }

    for (const uid of targetUserIds) {
        // Close any open-ended previous assignment strictly before new effective_from
        await db.execute(`
            UPDATE user_schedule_assignments
            SET effective_to = DATE_SUB(?, INTERVAL 1 DAY)
            WHERE user_id = ? AND effective_to IS NULL AND effective_from < ?
        `, [effFrom, uid, effFrom]);

        // Replace overlapping same-date open assignment
        await db.execute(`
            DELETE FROM user_schedule_assignments
            WHERE user_id = ? AND effective_from >= ?
        `, [uid, effFrom]);

        await db.execute(`
            INSERT INTO user_schedule_assignments (
                organization_id, company_id, user_id, schedule_id, effective_from, effective_to
            ) VALUES (?, ?, ?, ?, ?, ?)
        `, [organizationId, companyId, uid, parseInt(schedule_id, 10), effFrom, effective_to || null]);
    }

    return { assignedCount: targetUserIds.length };
};

const removeScheduleAssignment = async (assignmentId, organizationId) => {
    const [res] = await db.execute(
        `DELETE FROM user_schedule_assignments WHERE id = ? AND organization_id = ?`,
        [parseInt(assignmentId, 10), organizationId]
    );
    if (res.affectedRows === 0) {
        const err = new Error("Shift assignment not found.");
        err.statusCode = 404;
        throw err;
    }
    return true;
};

/**
 * Holiday Calendar CRUD
 */
const getHolidays = async (organizationId, companyId, year = null) => {
    let query = `
        SELECT * FROM attendance_holidays
        WHERE organization_id = ? AND (company_id = ? OR company_id = 1) AND is_active = TRUE
    `;
    const params = [organizationId, companyId];
    if (year) {
        query += ` AND YEAR(holiday_date) = ?`;
        params.push(parseInt(year, 10));
    }
    query += ` ORDER BY holiday_date ASC`;
    const [rows] = await db.execute(query, params);
    return rows;
};

const createHoliday = async (organizationId, companyId, { holiday_date, name, holiday_type = "PUBLIC", description = null }) => {
    if (!holiday_date || !name || !String(name).trim()) {
        const err = new Error("Holiday date and name are required.");
        err.statusCode = 400;
        throw err;
    }

    await db.execute(`
        INSERT INTO attendance_holidays (organization_id, company_id, holiday_date, name, holiday_type, description, is_active)
        VALUES (?, ?, ?, ?, ?, ?, TRUE)
        ON DUPLICATE KEY UPDATE
            name = VALUES(name),
            holiday_type = VALUES(holiday_type),
            description = VALUES(description),
            is_active = TRUE
    `, [organizationId, companyId, holiday_date, String(name).trim(), holiday_type, description || null]);

    const [rows] = await db.execute(
        `SELECT * FROM attendance_holidays WHERE organization_id = ? AND company_id = ? AND holiday_date = ?`,
        [organizationId, companyId, holiday_date]
    );
    return rows[0];
};

const deleteHoliday = async (holidayId, organizationId) => {
    const [res] = await db.execute(
        `DELETE FROM attendance_holidays WHERE id = ? AND organization_id = ?`,
        [parseInt(holidayId, 10), organizationId]
    );
    if (res.affectedRows === 0) {
        const err = new Error("Holiday not found.");
        err.statusCode = 404;
        throw err;
    }
    return true;
};

/**
 * Leave / Time-Off Request & Approval Workflow (integrates into attendance_daily_summaries as ON_LEAVE)
 */
const createLeaveRequest = async (userId, organizationId, companyId, { leave_type = "CASUAL", start_date, end_date, reason }) => {
    if (!start_date || !end_date || !reason || !String(reason).trim()) {
        const err = new Error("Start date, end date, and reason are required.");
        err.statusCode = 400;
        throw err;
    }
    const start = new Date(start_date);
    const end = new Date(end_date);
    if (end < start) {
        const err = new Error("End date cannot be earlier than start date.");
        err.statusCode = 400;
        throw err;
    }

    const schedule = await getUserSchedule(userId, organizationId, companyId);
    const workDays = Array.isArray(schedule?.work_days) ? schedule.work_days.map(Number) : [1, 2, 3, 4, 5];

    let dayCount = 0;
    const cur = new Date(start);
    while (cur <= end) {
        const isoDay = cur.getDay() === 0 ? 7 : cur.getDay();
        if (workDays.includes(isoDay)) dayCount += 1;
        cur.setDate(cur.getDate() + 1);
    }
    if (dayCount === 0) dayCount = Math.max(1, Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1);

    const [res] = await db.execute(`
        INSERT INTO attendance_leave_requests (
            organization_id, company_id, user_id, leave_type, start_date, end_date, total_days, reason, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')
    `, [organizationId, companyId, userId, leave_type, start_date, end_date, dayCount, String(reason).trim()]);

    return res.insertId;
};

const getLeaveRequests = async (userId, organizationId, companyId, isManager = false, statusFilter = null) => {
    let query = `
        SELECT
            alr.*,
            u.name AS user_name,
            u.email AS user_email,
            dept.department_name,
            rev.name AS reviewer_name
        FROM attendance_leave_requests alr
        JOIN users u ON u.id = alr.user_id
        LEFT JOIN departments dept ON dept.id = u.department_id
        LEFT JOIN users rev ON rev.id = alr.reviewer_id
        WHERE alr.organization_id = ?
    `;
    const params = [organizationId];

    if (!isManager) {
        query += ` AND alr.user_id = ?`;
        params.push(userId);
    } else {
        query += ` AND (alr.company_id = ? OR ? = 1)`;
        params.push(companyId, companyId);
    }

    if (statusFilter && statusFilter !== "ALL") {
        query += ` AND alr.status = ?`;
        params.push(statusFilter);
    }

    query += ` ORDER BY alr.created_at DESC`;
    const [rows] = await db.execute(query, params);
    return rows;
};

const reviewLeaveRequest = async (leaveId, reviewerId, organizationId, companyId, { status, reviewer_comment }) => {
    const [rows] = await db.execute(
        `SELECT * FROM attendance_leave_requests WHERE id = ? AND organization_id = ?`,
        [parseInt(leaveId, 10), organizationId]
    );
    if (!rows.length) {
        const err = new Error("Leave request not found.");
        err.statusCode = 404;
        throw err;
    }
    const lv = rows[0];
    if (lv.status !== "PENDING") {
        const err = new Error(`Leave request has already been ${lv.status.toLowerCase()}.`);
        err.statusCode = 400;
        throw err;
    }

    const policy = await getAttendancePolicy(organizationId, lv.company_id || companyId);
    if (policy.prevent_self_approval && Number(lv.user_id) === Number(reviewerId)) {
        const err = new Error("Separation of duties: you cannot approve or reject your own leave request.");
        err.statusCode = 403;
        throw err;
    }

    await db.execute(`
        UPDATE attendance_leave_requests
        SET status = ?, reviewer_id = ?, reviewed_at = CURRENT_TIMESTAMP, reviewer_comment = ?
        WHERE id = ?
    `, [status, reviewerId, reviewer_comment || null, lv.id]);

    if (status === "APPROVED") {
        const schedule = await getUserSchedule(lv.user_id, organizationId, lv.company_id || companyId);
        const workDays = Array.isArray(schedule?.work_days) ? schedule.work_days.map(Number) : [1, 2, 3, 4, 5];

        const cur = new Date(lv.start_date);
        const last = new Date(lv.end_date);
        while (cur <= last) {
            const isoDay = cur.getDay() === 0 ? 7 : cur.getDay();
            if (workDays.includes(isoDay)) {
                const dateStr = formatDateOnly(cur);
                await db.execute(`
                    INSERT INTO attendance_daily_summaries (
                        organization_id, company_id, user_id, work_date, schedule_id,
                        expected_work_minutes, status, is_regularized
                    ) VALUES (?, ?, ?, ?, ?, ?, 'ON_LEAVE', TRUE)
                    ON DUPLICATE KEY UPDATE
                        status = 'ON_LEAVE',
                        is_regularized = TRUE,
                        updated_at = CURRENT_TIMESTAMP
                `, [
                    organizationId, lv.company_id || companyId, lv.user_id, dateStr,
                    schedule ? schedule.id : null,
                    schedule ? Number(schedule.full_day_threshold_minutes || 480) : 480
                ]);
            }
            cur.setDate(cur.getDate() + 1);
        }
    }

    return true;
};

/**
 * Attendance Anomaly & Overtime Report (ATT-03)
 */
const getAnomalyReport = async (organizationId, companyId, { startDate, endDate, departmentId = null } = {}) => {
    const end = endDate || formatDateOnly(new Date());
    const startDt = new Date(end);
    startDt.setDate(startDt.getDate() - 30);
    const start = startDate || formatDateOnly(startDt);

    let query = `
        SELECT
            ads.id,
            ads.user_id,
            ads.work_date,
            ads.status,
            ads.first_clock_in,
            ads.last_clock_out,
            ads.total_work_minutes,
            ads.total_break_minutes,
            ads.late_minutes,
            ads.early_exit_minutes,
            ads.overtime_minutes,
            ads.is_regularized,
            u.name AS user_name,
            u.email AS user_email,
            dept.department_name,
            ws.name AS schedule_name
        FROM attendance_daily_summaries ads
        JOIN users u ON u.id = ads.user_id
        LEFT JOIN departments dept ON dept.id = u.department_id
        LEFT JOIN work_schedules ws ON ws.id = ads.schedule_id
        WHERE ads.organization_id = ?
          AND (ads.company_id = ? OR ? = 1)
          AND ads.work_date BETWEEN ? AND ?
          AND (
              ads.late_minutes > 0
              OR ads.early_exit_minutes > 0
              OR ads.overtime_minutes > 0
              OR ads.status IN ('LATE', 'HALF_DAY', 'ABSENT')
              OR (ads.first_clock_in IS NOT NULL AND ads.last_clock_out IS NULL AND ads.work_date < CURDATE())
          )
    `;
    const params = [organizationId, companyId, companyId, start, end];

    if (departmentId) {
        query += ` AND u.department_id = ?`;
        params.push(parseInt(departmentId, 10));
    }

    query += ` ORDER BY ads.work_date DESC, u.name ASC LIMIT 300`;
    const [rows] = await db.execute(query, params);

    let geoQuery = `
        SELECT ae.id, ae.user_id, ae.event_time, ae.location_type, ae.geofence_status,
               u.name AS user_name, dept.department_name
        FROM attendance_events ae
        JOIN users u ON u.id = ae.user_id
        LEFT JOIN departments dept ON dept.id = u.department_id
        WHERE ae.organization_id = ?
          AND (ae.company_id = ? OR ? = 1)
          AND DATE(ae.event_time) BETWEEN ? AND ?
          AND ae.geofence_status = 'OUTSIDE_RANGE'
    `;
    const geoParams = [organizationId, companyId, companyId, start, end];
    if (departmentId) {
        geoQuery += ` AND u.department_id = ?`;
        geoParams.push(parseInt(departmentId, 10));
    }
    const [outsideRangeEvents] = await db.execute(geoQuery, geoParams);

    const anomalies = rows.map((r) => {
        const flags = [];
        const todayStr = formatDateOnly(new Date());
        const recDateStr = formatDateOnly(r.work_date);
        if (r.first_clock_in && !r.last_clock_out && recDateStr < todayStr) flags.push("MISSING_CLOCK_OUT");
        if (r.late_minutes > 0 || r.status === "LATE") flags.push("LATE_ARRIVAL");
        if (r.early_exit_minutes > 0) flags.push("EARLY_EXIT");
        if (r.status === "HALF_DAY") flags.push("HALF_DAY");
        if (r.status === "ABSENT") flags.push("ABSENT");
        if (r.overtime_minutes > 0) flags.push("OVERTIME");

        return {
            ...r,
            work_date: recDateStr,
            flags
        };
    });

    const summary = {
        totalRecords: anomalies.length,
        missedClockOuts: anomalies.filter((a) => a.flags.includes("MISSING_CLOCK_OUT")).length,
        lateArrivals: anomalies.filter((a) => a.flags.includes("LATE_ARRIVAL")).length,
        earlyExits: anomalies.filter((a) => a.flags.includes("EARLY_EXIT")).length,
        halfDays: anomalies.filter((a) => a.flags.includes("HALF_DAY")).length,
        overtimeDays: anomalies.filter((a) => a.flags.includes("OVERTIME")).length,
        outsideGeofenceCount: outsideRangeEvents.length
    };

    return { startDate: start, endDate: end, summary, anomalies, outsideRangeEvents };
};

module.exports = {
    initAttendanceTables,
    getUserSchedule,
    recordAttendanceEvent,
    getTodayAttendance,
    getAttendanceHistory,
    requestAttendanceAdjustment,
    getAttendanceAdjustments,
    reviewAttendanceAdjustment,
    getTeamAttendanceBoard,
    getWorkSchedules,
    createWorkSchedule,
    updateWorkSchedule,
    deleteWorkSchedule,
    getScheduleAssignments,
    assignUserSchedule,
    removeScheduleAssignment,
    getHolidays,
    createHoliday,
    deleteHoliday,
    createLeaveRequest,
    getLeaveRequests,
    reviewLeaveRequest,
    getAttendancePolicy,
    updateAttendancePolicy,
    getAnomalyReport
};
