// Piggy Bank: move money between the shared wallet and savings (safe from bets and the Tax Man).
// Withdrawals pay the raccoon a fee; savings earn interest per cleared round (run.ts).

import type { ClientMsg } from "../protocol";
import { BANK, BANK_FEE } from "../layout";
import { num, type Player, type RoomApi, type RoomModule } from "./module";
import type { RunModule } from "./run";

/** Piggy Bank: move money between the wallet and savings (stand at the booth). */
export type BankClientMsg = { t: "bank"; action: "deposit" | "withdraw"; amount: number };

export class BankModule implements RoomModule {
  name = "bank";
  private api!: RoomApi;

  init(api: RoomApi) {
    this.api = api;
  }

  handle(p: Player, msg: ClientMsg): boolean {
    if (msg.t !== "bank") return false;
    this.on(p, msg);
    return true;
  }

  private on(p: Player, msg: BankClientMsg) {
    const run = this.api.mod<RunModule>("run");
    const err = (m: string) => this.api.error(p.id, m);
    if (run.phase !== "playing") return err("The bank opens when the run starts");
    if (Math.hypot(p.x - BANK.x, p.z - BANK.z) > BANK.reach) return err("Walk up to the Piggy Bank");
    if (!num(msg.amount) || msg.amount < 1) return;
    const amount = Math.floor(msg.amount);
    if (msg.action === "deposit") {
      if (amount > run.money) return err("Not enough in the wallet");
      run.money -= amount;
      run.savings += amount;
      this.api.send(null, { t: "wallet", money: run.money, delta: -amount, by: p.id, reason: "bank deposit" });
      this.api.send(null, { t: "feed", text: `${p.name} stashed ${amount} in the Piggy Bank`, kind: "info" });
    } else if (msg.action === "withdraw") {
      if (amount > run.savings) return err("Not that much in savings");
      const fee = Math.ceil(amount * BANK_FEE);
      run.savings -= amount;
      run.money += amount - fee;
      this.api.send(null, { t: "wallet", money: run.money, delta: amount - fee, by: p.id, reason: "bank withdrawal" });
      this.api.send(null, { t: "feed", text: `${p.name} took ${amount} out of the Piggy Bank (raccoon fee ${fee})`, kind: "info" });
    } else return;
    run.afterMoney();
  }
}
