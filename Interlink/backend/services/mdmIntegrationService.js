const db = require("../config/db.js");
const { getApprovedDevice } = require("../models/deviceModel.js");

const getDeviceTrustPosture = async ({ organizationId, userId, deviceId }) => {
    if (!deviceId) {
        return {
            trustStatus: "unidentified",
            isApprovedDevice: false,
            isMdmManaged: false,
            isMdmCompliant: false,
            isCompromised: false,
            mdmRecord: null
        };
    }

    const [approvedDevice, mdmRows] = await Promise.all([
        userId ? getApprovedDevice(userId, deviceId).catch(() => null) : Promise.resolve(null),
        db
            .execute(
                `SELECT * FROM device_mdm_posture WHERE organization_id = ? AND device_id = ? LIMIT 1`,
                [organizationId, String(deviceId).trim()]
            )
            .then(([rows]) => rows[0] || null)
            .catch(() => null)
    ]);

    const isApprovedDevice = !!approvedDevice;
    const isMdmManaged = !!(mdmRows && mdmRows.is_managed);
    const isMdmCompliant = !!(mdmRows && mdmRows.is_compliant);
    const isCompromised = !!(mdmRows && mdmRows.compromised_flag);

    let trustStatus = "unmanaged";
    if (isCompromised) trustStatus = "compromised";
    else if (isMdmManaged && isMdmCompliant) trustStatus = "mdm_compliant";
    else if (isMdmManaged) trustStatus = "mdm_noncompliant";
    else if (isApprovedDevice) trustStatus = "approved_browser";

    return {
        trustStatus,
        isApprovedDevice,
        isMdmManaged,
        isMdmCompliant,
        isCompromised,
        mdmRecord: mdmRows
    };
};

const syncDeviceMdmPosture = async ({
    organizationId,
    companyId,
    deviceId,
    userId = null,
    provider = "custom_mdm",
    deviceName = null,
    osVersion = null,
    isManaged = true,
    isCompliant = true,
    diskEncrypted = true,
    compromisedFlag = false
}) => {
    await db.execute(
        `INSERT INTO device_mdm_posture
            (organization_id, company_id, device_id, user_id, provider, device_name, os_version,
             is_managed, is_compliant, disk_encrypted, compromised_flag)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
            user_id = COALESCE(VALUES(user_id), user_id),
            provider = VALUES(provider),
            device_name = VALUES(device_name),
            os_version = VALUES(os_version),
            is_managed = VALUES(is_managed),
            is_compliant = VALUES(is_compliant),
            disk_encrypted = VALUES(disk_encrypted),
            compromised_flag = VALUES(compromised_flag),
            synced_at = NOW()`,
        [
            organizationId,
            companyId,
            String(deviceId).trim(),
            userId ? Number(userId) : null,
            provider,
            deviceName,
            osVersion,
            isManaged ? 1 : 0,
            isCompliant ? 1 : 0,
            diskEncrypted ? 1 : 0,
            compromisedFlag ? 1 : 0
        ]
    );
};

module.exports = {
    getDeviceTrustPosture,
    syncDeviceMdmPosture
};
