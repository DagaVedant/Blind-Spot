# Trains neural-network/net.json. Run from the repo root: python neural-network/train-net.py <folder with train.jsonl and test.jsonl>
import glob, json, random, sys, time, torch, torch.nn as nn, torch.nn.functional as F

D = sys.argv[1]; H = 128; ROUNDS = 8; dev = "cuda"
torch.manual_seed(0)

def load(path):
    return [json.loads(l) for f in sorted(glob.glob(path)) for l in open(f)]

def batch(rows):
    x, y, src, dst, ns, nd = [], [], [], [], 0, 0
    for r in rows:
        x += r["x"]
        y += [v / r["demand"][s] for v, s in zip(r["y"], r["src"])]
        src += [s + ns for s in r["src"]]
        dst += [d + nd for d in r["dst"]]
        ns += len(r["demand"]); nd += len(r["room"])
    t = lambda v, k=torch.float32: torch.tensor(v, dtype=k, device=dev)
    return t(x), t(y).clamp(0, 1), t(src, torch.long), t(dst, torch.long), ns, nd

def pool(h, idx, n):
    total = torch.zeros(n, h.shape[1], device=h.device).index_add_(0, idx, h)
    count = torch.zeros(n, 1, device=h.device).index_add_(0, idx, torch.ones(len(idx), 1, device=h.device))
    top = torch.zeros(n, h.shape[1], device=h.device).scatter_reduce_(0, idx[:, None].expand_as(h), h, "amax", include_self=False)
    return torch.cat([total / count.clamp(min=1), top], 1)[idx]

class Net(nn.Module):
    def __init__(s):
        super().__init__()
        s.enc = nn.Linear(7, H)
        s.step = nn.ModuleList(nn.Sequential(nn.Linear(H * 5, H), nn.ReLU(), nn.Linear(H, H)) for _ in range(ROUNDS))
        s.norm = nn.ModuleList(nn.LayerNorm(H) for _ in range(ROUNDS))
        s.out = nn.Linear(H, 2)
    def forward(s, x, src, dst, ns, nd):
        h = s.enc(x)
        for f, n in zip(s.step, s.norm):
            h = n(h + f(torch.cat([h, pool(h, src, ns), pool(h, dst, nd)], 1)))
        return s.out(h)

# fill beds pair by pair in the order of key; return (ambulances placed, total drive)
def fill(r, key):
    left, room, placed, drive = list(r["demand"]), list(r["room"]), 0.0, 0.0
    for e in sorted(range(len(key)), key=key.__getitem__):
        i, j = r["src"][e], r["dst"][e]
        a = min(left[i], room[j])
        if a > 0:
            left[i] -= a; room[j] -= a; placed += a; drive += a * r["minutes"][e]
    return placed, drive

# try several orderings (then noisy copies of the best) and keep the cheapest plan that places the most
def search(r, logit, tries):
    order = lambda w, noise: fill(r, [m - w * (l + noise * random.gauss(0, 1)) for m, l in zip(r["minutes"], logit)])
    plans = [(order(w, 0), w) for w in (0, 1, 2, 3, 5, 8, 12, 20)]
    best, w = max(plans, key=lambda p: (round(p[0][0], 3), -p[0][1]))
    for _ in range(tries):
        plan = order(w or 2, random.choice((0.3, 1, 2)))
        if (round(plan[0], 3), -plan[1]) > (round(best[0], 3), -best[1]):
            best = plan
    return best

def searched(net, rows, tries):
    gaps = []
    with torch.no_grad():
        for r in rows:
            logit = net(*[v for i, v in enumerate(batch([r])) if i != 1])[:, 1].tolist()
            best = sum(v * m for v, m in zip(r["y"], r["minutes"]))
            p, d = search(r, logit, tries)
            if best > 0 and abs(p - sum(r["y"])) < 1e-3:
                gaps.append(d / best - 1)
    return {"tries": tries, "mean over optimal": round(sum(gaps) / len(gaps), 4), "exact": round(sum(g < 0.001 for g in gaps) / len(gaps), 3), "cases": len(gaps)}

def score(net, rows, weights=(0, 2, 5, 10, 20, 40)):
    res = {w: [] for w in weights}
    with torch.no_grad():
        for r in rows:
            out = net(*[v for i, v in enumerate(batch([r])) if i != 1])
            logit = out[:, 1].tolist()
            best = sum(v * m for v, m in zip(r["y"], r["minutes"])); placed = sum(r["y"])
            if best <= 0: continue
            for w in weights:
                p, d = fill(r, [m - w * l for m, l in zip(r["minutes"], logit)])
                if abs(p - placed) < 1e-3: res[w].append(d / best - 1)
    return {w: (round(sum(v) / len(v), 4), round(sum(g < 0.001 for g in v) / len(v), 3), len(v)) for w, v in res.items()}

train, test = load(D + "/train*.jsonl"), load(D + "/test.jsonl")
net = Net().to(dev)
print("params", sum(p.numel() for p in net.parameters()), flush=True)
opt = torch.optim.AdamW(net.parameters(), 2e-3)
EPOCHS, B = 30, 64
batches = [batch(train[i:i + B]) for i in range(0, len(train), B)]
sched = torch.optim.lr_scheduler.OneCycleLR(opt, 3e-3, total_steps=EPOCHS * len(batches))
t0 = time.time()
for ep in range(EPOCHS):
    total = 0
    for i in torch.randperm(len(batches)).tolist():
        x, y, src, dst, ns, nd = batches[i]
        out = net(x, src, dst, ns, nd)
        loss = F.binary_cross_entropy_with_logits(out[:, 0], y) + F.binary_cross_entropy_with_logits(out[:, 1], (y > 1e-6).float())
        opt.zero_grad(); loss.backward(); torch.nn.utils.clip_grad_norm_(net.parameters(), 1); opt.step(); sched.step()
        total += loss.item()
    if ep % 5 == 4:
        print("epoch", ep + 1, "loss", round(total / len(batches), 4), "(mean over optimal, share exactly optimal, cases)", score(net, test[:400]), round(time.time() - t0), "s", flush=True)
        torch.save(net.state_dict(), D + "/net.pt")
print("FINAL", score(net, test), flush=True)

# fine-tune on the hard cases: outages where hospitals compete for the same beds
hard = [r for r in train if len(r["demand"]) > 1]
batches = [batch(hard[i:i + B]) for i in range(0, len(hard), B)]
opt = torch.optim.AdamW(net.parameters(), 3e-4)
sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, 6 * len(batches))
for ep in range(6):
    for i in torch.randperm(len(batches)).tolist():
        x, y, src, dst, ns, nd = batches[i]
        out = net(x, src, dst, ns, nd)
        loss = F.binary_cross_entropy_with_logits(out[:, 0], y) + F.binary_cross_entropy_with_logits(out[:, 1], (y > 1e-6).float())
        opt.zero_grad(); loss.backward(); torch.nn.utils.clip_grad_norm_(net.parameters(), 1); opt.step(); sched.step()
    torch.save(net.state_dict(), D + "/net.pt")
    print("fine-tune", ep + 1, score(net, test[:400]), flush=True)
for tries in (0, 50, 500):
    print("SEARCH", searched(net, test[:1000], tries), flush=True)

sd = {k: v.cpu() for k, v in net.state_dict().items()}
r = lambda t: [r(v) for v in t] if t.dim() > 1 else [round(float(v), 4) for v in t]
lin = lambda n: {"w": r(sd[n + ".weight"]), "b": r(sd[n + ".bias"])}
net = {"enc": lin("enc"), "step": [[lin(f"step.{k}.0"), lin(f"step.{k}.2")] for k in range(ROUNDS)],
       "norm": [{"w": [r(sd[f"norm.{k}.weight"])], "b": r(sd[f"norm.{k}.bias"])} for k in range(ROUNDS)], "out": lin("out")}
open("neural-network/net.json", "w").write(json.dumps(net, separators=(",", ":")) + "\n")
