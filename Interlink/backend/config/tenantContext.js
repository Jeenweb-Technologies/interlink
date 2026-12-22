const { AsyncLocalStorage } = require("async_hooks");

const tenantStorage = new AsyncLocalStorage();

function runWithTenantContext(contextValue, fn) {
    return tenantStorage.run(contextValue, fn);
}

function getTenantContext() {
    return tenantStorage.getStore() || null;
}

function getCurrentTenant() {
    return tenantStorage.getStore()?.tenant || null;
}

function getCurrentTenantPool() {
    return tenantStorage.getStore()?.pool || null;
}

function isInTenantContext() {
    return Boolean(tenantStorage.getStore()?.pool);
}

module.exports = {
    tenantStorage,
    runWithTenantContext,
    getTenantContext,
    getCurrentTenant,
    getCurrentTenantPool,
    isInTenantContext
};
