import React, { useEffect, useMemo, useState } from "react";
import { View, Text } from "react-native";
import {
  initiateDateStake,
  authorizeDateStake,
  cancelDateStake,
  type DateStake,
} from "../../api/stakes";
import { notify, scheduleReminder } from "../../services/notifications";
import { registerForPushNotificationsAsync, scheduleLocalNotification, ensureDefaultChannel } from "../../services/pushNotifications";
import { stakeStyles } from "./StakeStyles";
import { StakeIntroScreen } from "./StakeIntroScreen";
import { StakeAmountScreen } from "./StakeAmountScreen";
import { StakeRulesScreen } from "./StakeRulesScreen";
import { StakeReviewScreen } from "./StakeReviewScreen";
import { StakeStatusScreen } from "./StakeStatusScreen";
import { fetchSession } from "../../api/session";

type Step = "intro" | "amount" | "rules" | "review" | "status";

export function StakeFlow() {
  const [step, setStep] = useState<Step>("intro");
  const [amountCents, setAmountCents] = useState<number>(500);
  const [graceWindowHours, setGraceWindowHours] = useState<number>(2);
  const [matchId, setMatchId] = useState("match_1");
  const [initiatorId, setInitiatorId] = useState("user_initiator");
  const [counterpartId, setCounterpartId] = useState("user_counterpart");
  const [stake, setStake] = useState<DateStake | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pushToken, setPushToken] = useState<string | null>(null);

  const stepLabel = useMemo(() => {
    const order: Step[] = ["intro", "amount", "rules", "review", "status"];
    const index = order.indexOf(step) + 1;
    return `Step ${index} of ${order.length}`;
  }, [step]);

  const goBack = () => {
    if (step === "intro") return;
    if (step === "amount") setStep("intro");
    if (step === "rules") setStep("amount");
    if (step === "review") setStep("rules");
    if (step === "status") setStep("review");
  };

  const handleStart = () => setStep("amount");
  const handleAmount = () => setStep("rules");
  const handleRules = () => setStep("review");

  useEffect(() => {
    // Load current user for initiatorId
    fetchSession()
      .then((session) => {
        if (session?.user?.id) {
          setInitiatorId(session.user.id);
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    // Register push channel/token
    void ensureDefaultChannel();
    registerForPushNotificationsAsync()
      .then((token) => setPushToken(token))
      .catch(() => undefined);
  }, []);

  const handleConfirm = async () => {
    setLoading(true);
    setError(null);
    try {
      const init = await initiateDateStake({
        matchId,
        initiatorId,
        counterpartId,
        amountCents,
        graceWindowHours,
        initiatorOptIn: true,
        counterpartOptIn: true,
      });
      const createdStake = init.stake;
      setStake(createdStake ?? null);
      notify("Stake created", "We created your refundable hold. Authorizing with PayPal...");

      const auth = await authorizeDateStake(createdStake!.id, initiatorId);
      const authorizedStake = auth.stake ?? createdStake;
      setStake(authorizedStake);
      notify("Stake authorized", "PayPal authorization is active.");

      // Local reminders (fallback to Alert on web)
      scheduleReminder("Date starting soon", "Auto-checking stake status before you meet.", 4_000);
      scheduleReminder("Stake release", "If you both show, the hold will release automatically.", 8_000);
      // Expo local notifications if permitted
      scheduleLocalNotification("Stake created", "Your refundable hold is active.", 1);
      scheduleLocalNotification("Meet soon", "We’ll release the hold when you both show up.", 5);

      setStep("status");
    } catch (err: any) {
      setError(err?.message || "Unable to start stake");
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = async () => {
    if (!stake) return;
    try {
      await cancelDateStake(stake.id, initiatorId, true);
      notify("Stake cancelled", "We released the hold within the grace window.");
      setStake({ ...stake, status: "failed", ruleOutcome: "grace_cancel" });
    } catch (err: any) {
      notify("Cancel failed", err?.message || "Unable to cancel stake");
    }
  };

  return (
    <View style={stakeStyles.card}>
      <Text style={stakeStyles.hint}>{stepLabel}</Text>

      {step === "intro" && <StakeIntroScreen onNext={handleStart} />}
      {step === "amount" && (
        <StakeAmountScreen
          amountCents={amountCents}
          onSelect={setAmountCents}
          onNext={handleAmount}
          onBack={goBack}
        />
      )}
      {step === "rules" && (
        <StakeRulesScreen
          graceWindowHours={graceWindowHours}
          onSelect={setGraceWindowHours}
          onNext={handleRules}
          onBack={goBack}
        />
      )}
      {step === "review" && (
        <StakeReviewScreen
          matchId={matchId}
          initiatorId={initiatorId}
          counterpartId={counterpartId}
          amountCents={amountCents}
          graceWindowHours={graceWindowHours}
          loading={loading}
          error={error}
          onChangeMatch={setMatchId}
          onChangeInitiator={setInitiatorId}
          onChangeCounterpart={setCounterpartId}
          onConfirm={handleConfirm}
          onBack={goBack}
        />
      )}
      {step === "status" && <StakeStatusScreen stake={stake} onCancel={handleCancel} />}
    </View>
  );
}
