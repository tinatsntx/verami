import { Router } from "express";

const router = Router();

router.post("/webhooks/twilio/sms", (req, res) => {
  console.log("[TWILIO SMS INBOUND]", req.body);
  res.type("text/xml").status(200).send("<Response></Response>");
});

export default router;
