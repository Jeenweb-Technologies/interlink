const {
    createUserType,
    getAllUserTypes,
    updateUserType,
    deleteUserType,
    getUserTypeById
} = require('../models/userTypeModel.js');
const { createAuditLog } = require('../models/auditLogModel.js');
const { getModuleForMaster } = require('../config/moduleRegistry.js');
const { getEnabledModulesForOrg } = require('../services/moduleService.js');

const filterPermissionsByTenantModules = async (req, permissions) => {
    if (!Array.isArray(permissions) || permissions.length === 0) return [];
    const role = String(req.user?.role || '').toLowerCase();
    if (role === 'super_admin' || role === 'super admin' || role === 'developer') {
        return permissions;
    }
    const orgId = req.user?.organization_id || 1;
    const enabled = new Set(await getEnabledModulesForOrg(orgId));
    return permissions.filter((p) => {
        const modKey = getModuleForMaster(p?.masterName);
        return !modKey || enabled.has(modKey);
    });
};

const addUserType = async (req, res) => {
    try {
        const { typeName, permissions } = req.body;
        const addedBy = req.user.id;
        const deviceId = req.headers['x-device-id'] || req.headers['device-id'] || 'Unknown';

        if (!typeName) {
            return res.status(400).json({ success: false, message: 'Type name is required' });
        }

        const filteredPermissions = await filterPermissionsByTenantModules(req, permissions || []);
        const userType = await createUserType(typeName, addedBy, deviceId, filteredPermissions);
        await createAuditLog(
            addedBy,
            req.user?.name || req.user?.username || 'Unknown',
            deviceId,
            'User Type Master',
            'created',
            null,
            {
                id: userType.insertId,
                type_name: typeName,
                permissions: filteredPermissions,
                added_by: addedBy,
                device_id: deviceId
            },
            null,
            req.user?.company_id || null,
            req.user?.organization_id || 1
        );

        res.status(201).json({
            success: true,
            message: 'User type added successfully',
            data: userType
        });
    } catch (error) {
        console.error('Error adding user type:', error);
        res.status(500).json({
            success: false,
            message: 'Internal server error'
        });
    }
};

const getAllUserTypesController = async (req, res) => {
    try {
        const userTypes = await getAllUserTypes();

        res.status(200).json({
            success: true,
            message: 'User types retrieved successfully',
            data: userTypes
        });
    } catch (error) {
        console.error('Error retrieving user types:', error);
        res.status(500).json({
            success: false,
            message: 'Internal server error'
        });
    }
};

const updateUserTypeController = async (req, res) => {
    try {
        const { id } = req.params;
        const { typeName, permissions } = req.body;

        if (!typeName) {
            return res.status(400).json({ success: false, message: 'Type name is required' });
        }

        const deviceId = req.headers['x-device-id'] || req.headers['device-id'] || 'Unknown';
        const beforeData = await getUserTypeById(id);
        if (!beforeData) {
            return res.status(404).json({ success: false, message: 'User type not found' });
        }

        const filteredPermissions = await filterPermissionsByTenantModules(req, permissions || []);
        await updateUserType(id, typeName, filteredPermissions);
        await createAuditLog(
            req.user?.id,
            req.user?.name || req.user?.username || 'Unknown',
            deviceId,
            'User Type Master',
            'updated',
            beforeData,
            {
                ...beforeData,
                type_name: typeName,
                permissions: filteredPermissions
            },
            null,
            req.user?.company_id || null,
            req.user?.organization_id || 1
        );

        res.status(200).json({ success: true, message: 'User type updated successfully' });
    } catch (error) {
        console.error('Error updating user type:', error);
        res.status(500).json({ success: false, message: 'Internal server error' });
    }
};

const deleteUserTypeController = async (req, res) => {
    try {
        const { id } = req.params;
        const beforeData = await getUserTypeById(id);
        if (!beforeData) {
            return res.status(404).json({ success: false, message: 'User type not found' });
        }

        const deviceId = req.headers['x-device-id'] || req.headers['device-id'] || 'Unknown';
        await deleteUserType(id);
        await createAuditLog(
            req.user?.id,
            req.user?.name || req.user?.username || 'Unknown',
            deviceId,
            'User Type Master',
            'deleted',
            beforeData,
            null,
            null,
            req.user?.company_id || null,
            req.user?.organization_id || 1
        );

        res.status(200).json({ success: true, message: 'User type deleted' });
    } catch (error) {
        console.error('Error deleting user type:', error);
        res.status(500).json({ success: false, message: 'Internal server error' });
    }
};

module.exports = {
    addUserType,
    getAllUserTypesController,
    updateUserTypeController,
    deleteUserTypeController
};