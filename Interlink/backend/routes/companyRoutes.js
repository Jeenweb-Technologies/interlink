const express = require("express");
const {
    getCompanies,
    createCompany,
    getCompanyDetails,
    switchActiveCompany,
    updateCompany,
    deleteCompany,
    getOrganizationBranding,
    updateOrganizationBrandingHandler
} = require("../controllers/companyController.js");
const { verifyToken, verifyPermission } = require("../middleware/authMiddleware.js");
const upload = require("../middleware/uploadMiddleware.js");

const router = express.Router();

const handleLogoUpload = (req, res, next) => {
    upload.fields([
        { name: "logo", maxCount: 1 },
        { name: "login_logo", maxCount: 1 },
        { name: "login_image", maxCount: 1 }
    ])(req, res, (err) => {
        if (err) {
            return res.status(400).json({
                success: false,
                message: err.message || "Invalid logo file upload"
            });
        }
        next();
    });
};

// All company routes require authentication
router.use(verifyToken);

// Organization-level branding & theme routes (must stay above /:id)
router.get("/organization", getOrganizationBranding);
router.put(
    "/organization",
    verifyPermission("organization_master", "update"),
    handleLogoUpload,
    updateOrganizationBrandingHandler
);

router.get("/", getCompanies);
router.post("/", createCompany);
router.get("/:id", getCompanyDetails);
router.put("/:id", updateCompany);
router.delete("/:id", deleteCompany);
router.post("/switch", switchActiveCompany);

module.exports = router;
