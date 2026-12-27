import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import Navbar from "@/components/landing/Navbar";
import Footer from "@/components/landing/Footer";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { KYC_FAILED } from "@/components/KycStatusPill";
import DocumentsCard from "@/components/DocumentsCard";
import HandoverCard from "@/components/HandoverCard";
import PaymentsCard from "@/components/PaymentsCard";
import ProgressCard, { type Progress } from "@/components/ProgressCard";
import RiderStatusPill from "@/components/RiderStatusPill";
import WorkEmailCard from "@/components/WorkEmailCard";

export default function Profile() {
  const { user, loading } = useSession();
  const navigate = useNavigate();
  const [status, setStatus] = useState<string>("Not Started");
  const [reason, setReason] = useState<string | null>(null);
  const [progress, setProgress] = useState<Progress>();

  useEffect(() => {
    if (!loading && !user) navigate("/login?next=/profile", { replace: true });
  }, [loading, user, navigate]);

  useEffect(() => {
    if (!user) return;
    supabase
      .from("kyc_verifications")
      .select("status, reason")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data?.status) setStatus(data.status);
        setReason(data?.reason ?? null);
      });
  }, [user]);

  const loadProgress = useCallback(async () => {
    const { data, error } = await supabase.rpc("my_progress");
    if (error) console.error("progress failed to load", error);
    else setProgress(data[0]);
  }, []);

  useEffect(() => {
    if (user) void loadProgress();
  }, [user, loadProgress]);

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />
      <main className="flex-1 container mx-auto px-4 py-10 md:py-14 max-w-3xl">
        <h1 className="font-heading text-3xl md:text-4xl">Your profile</h1>

        <Card className="mt-6 p-5 md:p-6 space-y-5">
          <div>
            <div className="text-sm text-muted-foreground">Email</div>
            <div className="font-medium break-all">{user?.email ?? "—"}</div>
          </div>

          {progress && (
            <div className="space-y-2">
              <div className="text-sm text-muted-foreground">Status</div>
              <RiderStatusPill rider={progress} />
            </div>
          )}

          {KYC_FAILED.includes(status) && (
            <p className="text-sm rounded-md bg-destructive/10 p-3">
              <span className="font-semibold text-destructive">ID check: </span>
              {reason ?? "Please try again with clear photos in good light."}
            </p>
          )}

          <div className="flex flex-col sm:flex-row gap-3">
            <Button
              variant="outline"
              size="lg"
              onClick={async () => {
                await supabase.auth.signOut();
                navigate("/", { replace: true });
              }}
            >
              Sign out
            </Button>
          </div>
        </Card>
        {progress && <ProgressCard progress={progress} onChange={loadProgress} />}
        {user && <PaymentsCard />}
        {user && <HandoverCard />}
        {user && <DocumentsCard userId={user.id} onChange={loadProgress} />}
        {user && progress?.plan !== "gig" && <WorkEmailCard onChange={loadProgress} />}
      </main>
      <Footer />
    </div>
  );
}
