import { Router } from "express";

const router = Router();

router.post("/sms", (req, res) => {
  console.log("[TWILIO SMS INBOUND]", req.body);
  res.type("text/xml").status(200).send("<Response></Response>");
});

router.post("/voice", (req, res) => {
  console.log("[TWILIO VOICE INBOUND]", req.body);
  res
    .type("text/xml")
    .status(200)
    .send('<Response><Say voice="alice">Hello from Verami!</Say></Response>');
});

export default router;
