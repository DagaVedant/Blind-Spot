# Route network

A graph neural net that proposes ambulance routes. The app uses its plan when it is within 5% of the exact solver's.

| File | What it is |
| --- | --- |
| `net.ts` | The model as run in the browser |
| `net.json` | Trained weights |
| `plans.mjs` | Writes training examples from the exact solver |
| `train-net.py` | Trains, fine-tunes, evaluates and writes `net.json` |

## Retrain

Needs Node 24 and Python 3.12 with PyTorch (a CUDA GPU; about 25 minutes on an RTX 5080 Laptop). Run from the
repo root. The current weights came from 101,000 training plans (seed `i * 7919`) and 2,000 test plans.

```bash
mkdir -p plans
for i in 1 2 3 4 5 6; do node neural-network/plans.mjs plans/train$i.jsonl 17000 $((i * 7919)) & done
node neural-network/plans.mjs plans/test.jsonl 2000 999 & wait
python neural-network/train-net.py plans
```

The plan files are a few hundred MB, so they are not committed. The same commands recreate them.
