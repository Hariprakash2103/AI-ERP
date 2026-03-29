const router = require("express").Router();
const controller = require("../controllers/invoicePdf.controller");

router.post("/generate", controller.generateInvoicePDF);

module.exports = router;