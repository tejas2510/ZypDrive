import { t } from "@/i18n";
import { useEffect, useMemo, useState } from "react";
import GstNote from "@/components/GstNote";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Info, Building2, Briefcase, ShieldCheck, Wallet, RefreshCw, Infinity as InfinityIcon } from "lucide-react";

const AVERAGE_SCOOTER_SPEED_KMPH = 20;

type PlanId = "corporate" | "gig";

const PLANS: Record<PlanId, {
  id: PlanId;
  name: string;
  tagline: string;
  price: number;
  deposit: number;
  Icon: typeof Briefcase;
}> = {
  corporate: {
    id: "corporate",
    name: "Corporate",
    tagline: "For corporate employees with a valid company ID",
    price: 6000,
    deposit: 2000,
    Icon: Building2,
  },
  gig: {
    id: "gig",
    name: "Gig Rider",
    tagline: "Built for delivery & gig workers",
    price: 7500,
    deposit: 3000,
    Icon: Briefcase,
  },
};

function formatMinutes(totalMins: number) {
  const hrs = Math.floor(totalMins / 60);
  const mins = Math.round(totalMins % 60);
  if (hrs <= 0) return t("{n} min", { n: mins });
  const hours = t(hrs > 1 ? "{n} hrs" : "{n} hr", { n: hrs });
  return mins > 0 ? `${hours} ${t("{n} min", { n: mins })}` : hours;
}

const PlanCard = ({ plan }: { plan: typeof PLANS[PlanId] }) => {
  const { Icon } = plan;
  return (
    <Card className="p-5 md:p-7 flex flex-col justify-between card-hover">
      <div>
        <div className="flex items-center gap-2">
          <div className="h-9 w-9 rounded-lg bg-primary/10 grid place-items-center">
            <Icon className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h3 className="font-heading text-lg md:text-xl leading-tight">{plan.name}</h3>
            <p className="text-xs text-muted-foreground">{plan.tagline}</p>
          </div>
        </div>

        <div className="mt-5 flex items-end gap-2">
          <span className="text-3xl md:text-4xl font-heading">₹{plan.price.toLocaleString()}</span>
          <span className="text-muted-foreground mb-1 text-sm">/ month<GstNote /></span>
        </div>
        <div className="text-xs text-muted-foreground mt-1.5">
          + ₹{plan.deposit.toLocaleString()} refundable deposit
          <span className="text-foreground/70"> (subject to the condition of the vehicle)</span>
        </div>

        <ul className="mt-5 space-y-2.5 text-sm">
          <li className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-primary inline-block" />
            Unlimited km — no extra-km charges
          </li>
          <li className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-primary inline-block" />
            {plan.id === "gig" ? "All maintenance & routine service free" : "Free routine service for the first year"}
          </li>

          <li className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-primary inline-block" />
            Charge at home only as required
          </li>
          <li className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-primary inline-block" />
            Monthly rental in advance
          </li>
          <li className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-primary inline-block" /> 7-day free trial
          </li>
        </ul>
      </div>
      <Button variant="hero" size="lg" className="mt-6 w-full" asChild>
        <a href="#contact">Get started</a>
      </Button>
    </Card>
  );
};

const PLAN_DEFAULTS: Record<PlanId, { days: number; kmsPerDay: number }> = {
  corporate: { days: 30, kmsPerDay: 40 },
  gig: { days: 30, kmsPerDay: 80 },
};

const Pricing = () => {
  const [planId, setPlanId] = useState<PlanId>("corporate");
  const plan = PLANS[planId];

  const [days, setDays] = useState(PLAN_DEFAULTS.corporate.days);
  const [kmsPerDay, setKmsPerDay] = useState(PLAN_DEFAULTS.corporate.kmsPerDay);
  const [petrolMileage, setPetrolMileage] = useState(40); // km/l for petrol scooter/bike
  const [petrolPrice, setPetrolPrice] = useState(105); // ₹/l
  const [bikeEmi, setBikeEmi] = useState(3500); // ₹/month EMI for owning a petrol 2-wheeler
  const [maintenance, setMaintenance] = useState(400); // ₹/month maintenance for petrol 2-wheeler

  useEffect(() => {
    const defaults = PLAN_DEFAULTS[planId];
    setDays(defaults.days);
    setKmsPerDay(defaults.kmsPerDay);
  }, [planId]);

  const results = useMemo(() => {
    const totalKm = kmsPerDay * days;

    const petrolFuel = petrolMileage > 0
      ? Math.round((totalKm / petrolMileage) * petrolPrice)
      : 0;
    const emi = Math.max(0, bikeEmi);
    const maint = Math.max(0, maintenance);
    const petrolTotal = petrolFuel + emi + maint;

    const scooterPerDayMins = (Math.max(0, kmsPerDay) / AVERAGE_SCOOTER_SPEED_KMPH) * 60;
    const ptPerDayMins = scooterPerDayMins * 4;
    // Realistic daily ceiling: up to 3 hrs/day.
    const savedPerDay = Math.min(180, Math.max(0, ptPerDayMins - scooterPerDayMins));
    const savedPerMonthMins = savedPerDay * Math.max(0, days);

    return { petrolFuel, emi, maint, petrolTotal, savedPerMonthMins };
  }, [days, kmsPerDay, petrolMileage, petrolPrice, bikeEmi, maintenance]);

  const isGig = plan.id === "gig";

  return (
    <section id="pricing" className="py-14 md:py-20 bg-secondary/50">
      <div className="container mx-auto px-4">
        <h2 className="font-heading text-3xl md:text-4xl text-center">Simple pricing</h2>
        <p className="text-center text-muted-foreground mt-2 max-w-xl mx-auto">
          Pick the plan that fits your routine. Transparent pricing, free routine service for the first year.
        </p>

        <div className="grid md:grid-cols-2 gap-6 mt-12 max-w-4xl mx-auto">
          <PlanCard plan={PLANS.corporate} />
          <PlanCard plan={PLANS.gig} />
        </div>

        <p className="text-center text-xs text-muted-foreground mt-4 max-w-2xl mx-auto">
          The Corporate plan needs a confirmed work email and a valid company ID. Deposits are refunded when you return the scooter, subject to
          the condition of the vehicle.
        </p>

        {/* Calculator */}
        <div className="max-w-4xl mx-auto mt-12">
          <Card className="p-5 md:p-8">
            <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
              <div>
                <h3 className="font-heading text-xl md:text-2xl">Your commute calculator</h3>
                <p className="text-sm text-muted-foreground">
                  Compare a Zypdrive subscription with running a petrol scooter/bike.
                </p>
              </div>
              <div className="flex gap-2 flex-wrap">
                {(Object.keys(PLANS) as PlanId[]).map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPlanId(id)}
                    className={`text-xs px-3 py-1.5 rounded-full border transition ${
                      planId === id
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background hover:bg-secondary border-border text-muted-foreground"
                    }`}
                  >
                    {PLANS[id].name}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-5">
              <div>
                <Label htmlFor="days">Working days + holidays / month</Label>
                <Input id="days" type="number" min={1} max={31} value={days} onChange={(e) => setDays(Number(e.target.value))} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <Label htmlFor="kms">Your commute (km/day)</Label>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button type="button" aria-label="Commute distance info" className="text-muted-foreground hover:text-foreground">
                        <Info className="h-4 w-4" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>
                      Total distance for both to-and-fro journeys in a day.
                    </TooltipContent>
                  </Tooltip>
                </div>
                <Input id="kms" type="number" min={0} max={200} value={kmsPerDay} onChange={(e) => setKmsPerDay(Number(e.target.value))} />
                {!isGig && (
                  <div className="text-xs text-muted-foreground mt-1">Public transport typically takes ~4× longer.</div>
                )}
              </div>

              <div>
                <Label htmlFor="mileage">Petrol scooter mileage (km/l)</Label>
                <Input id="mileage" type="number" min={10} max={100} value={petrolMileage} onChange={(e) => setPetrolMileage(Number(e.target.value))} />
                <div className="text-xs text-muted-foreground mt-1">Typical range is 40–55 km/l.</div>
              </div>
              <div>
                <Label htmlFor="petrolPrice">Petrol price (₹/litre)</Label>
                <Input id="petrolPrice" type="number" min={50} max={200} value={petrolPrice} onChange={(e) => setPetrolPrice(Number(e.target.value))} />
                <div className="text-xs text-muted-foreground mt-1">Karnataka average is around ₹100–₹110/l.</div>
              </div>
              <div>
                <Label htmlFor="emi">Bike / scooter EMI (₹/month)</Label>
                <Input id="emi" type="number" min={0} max={20000} value={bikeEmi} onChange={(e) => setBikeEmi(Number(e.target.value))} />
                <div className="text-xs text-muted-foreground mt-1">Typical EMI is ₹3,000–₹4,500/month.</div>
              </div>
              <div>
                <Label htmlFor="maint">Maintenance (₹/month)</Label>
                <Input id="maint" type="number" min={0} max={5000} value={maintenance} onChange={(e) => setMaintenance(Number(e.target.value))} />
                <div className="text-xs text-muted-foreground mt-1">Servicing, oil, tyres, small repairs (~₹400/month).</div>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-4">
              <Card className="p-3 md:p-4 bg-primary/5 border-primary/20">
                <div className="text-muted-foreground text-xs">Zypdrive — {plan.name} (month)</div>
                <div className="text-xl md:text-2xl font-heading text-primary">₹{plan.price.toLocaleString()}<span className="text-sm font-normal"><GstNote /></span></div>
              </Card>
              <Card className="p-3 md:p-4 bg-background">
                <div className="text-muted-foreground text-xs">Petrol + maintenance + EMI (month)</div>
                <div className="text-xl md:text-2xl font-heading">₹{results.petrolTotal.toLocaleString()}</div>
                <div className="text-[11px] text-muted-foreground mt-1">
                  Petrol ₹{results.petrolFuel.toLocaleString()} + Maint. ₹{results.maint.toLocaleString()} + EMI ₹{results.emi.toLocaleString()}
                </div>
              </Card>

            </div>

            {!isGig && (
              <Card className="mt-4 p-3 md:p-4 bg-primary/5 border-primary/20">
                <div className="text-muted-foreground text-xs">Time saved per month</div>
                <div className="text-2xl md:text-3xl font-heading text-primary">{formatMinutes(results.savedPerMonthMins)}</div>
              </Card>
            )}

            <p className="mt-4 text-xs text-muted-foreground">
              Estimates vary by route & traffic. Home charging adds roughly ₹8–10 a day.
            </p>
          </Card>
        </div>


        <div className="max-w-5xl mx-auto mt-14">
          <h3 className="text-center font-heading text-xl md:text-2xl mb-2">Included in every subscription</h3>
          <p className="text-center text-sm text-muted-foreground max-w-xl mx-auto mb-6">
            Everything you need to ride worry-free — no hidden charges, no surprises.
          </p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                Icon: ShieldCheck,
                title: "Free routine service",
                body: "First 12 months included. From year 2, get 50% off actual service charges.",
              },
              {
                Icon: Wallet,
                title: "Refundable deposit",
                body: "₹2,000 on Corporate, ₹3,000 on Gig Rider. Refunded on return, subject to the condition of the vehicle.",
              },
              {
                Icon: RefreshCw,
                title: "Simple renewals",
                body: "Continue at the prevailing rental. There is no renewal fee.",
              },
              {
                Icon: InfinityIcon,
                title: "Unlimited km",
                body: "Ride as much as you need. No monthly cap and no extra-km charges.",
              },
            ].map(({ Icon, title, body }) => (
              <Card key={title} className="p-4 md:p-5 text-center bg-secondary/30">
                <span className="flex items-center justify-center w-10 h-10 rounded-full bg-primary/10 mx-auto">
                  <Icon className="w-5 h-5 text-primary" />
                </span>
                <div className="font-medium text-sm md:text-base mt-3">{title}</div>
                <p className="text-xs md:text-sm text-muted-foreground mt-1 leading-relaxed">{body}</p>
              </Card>
            ))}
          </div>
        </div>

      </div>
    </section>
  );
};

export default Pricing;
