"""Retrain Sentinel's link model on the clues the live site can really read.

The old model was trained on 87 features, but app.py can only compute 52 of them from a link.
Here every feature comes from app.py's own extract_url_features(), so training = live use.

  python train_url_model.py --baseline   score the current model on well-known safe links only
  python train_url_model.py              train, compare old and new, save a CANDIDATE (installs nothing)

Data (CC BY 4.0, downloaded by hand from Mendeley Data):
  dataset_B_05_2020.csv        https://data.mendeley.com/datasets/c2gw7fy2j4/3   training + test
  url_features_extracted1.csv  https://data.mendeley.com/datasets/hx4m73v2sf     extra test only
"""
import ast, hashlib, json, os, pickle, re, sys
from urllib.parse import urlparse
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SERVER = os.path.dirname(HERE)
DATA = os.path.join(HERE, "url_data")
SHA = {
    "dataset_B_05_2020.csv": "21093e2902e5441c86a6daf95e86e7c332046e477fdf109a579d7bd81e586d6c",
    "url_features_extracted1.csv": "8685e7901c3b4e73eb43c106cb166cc932dd14f76960a032c713c2c32f09dbcd",
}
# Well-known real pages: never trained on (their whole domains are removed from training).
SAFE = """https://www.bbc.com/news https://www.emirates.com/ae/english/ https://www.python.org/downloads/
https://en.wikipedia.org/wiki/Deepfake https://www.khaleejtimes.com/ https://u.ae/en/ https://www.nytimes.com/
https://www.booking.com/ https://news.ycombinator.com/ https://www.dubaipolice.gov.ae/ https://www.moi.gov.ae/en/default.aspx
https://tdra.gov.ae/en https://www.gulfnews.com/uae https://www.noon.com/uae-en/ https://www.etisalat.ae/en/index.jsp
https://www.du.ae/personal https://www.adcb.com/en/personal/ https://www.bankfab.com/en-ae/personal https://www.zu.ac.ae/main/en/
https://www.uaeu.ac.ae/en/ https://www.reuters.com/world/ https://www.theguardian.com/international https://edition.cnn.com/
https://www.nature.com/articles/ https://arxiv.org/abs/2010.12847 https://developer.mozilla.org/en-US/docs/Web/JavaScript
https://nodejs.org/en/download https://react.dev/learn https://www.mongodb.com/docs/manual/ https://huggingface.co/models
https://www.kaggle.com/datasets https://www.coursera.org/courses https://www.udemy.com/ https://www.airbnb.com/
https://www.ikea.com/ae/en/ https://www.samsung.com/ae/ https://www.dropbox.com/login https://www.spotify.com/ae-en/premium/
https://www.reddit.com/r/technology/ https://www.who.int/news-room/fact-sheets""".split()


def load_extractor():
    """Take extract_url_features and its word lists out of app.py without starting the server."""
    tree = ast.parse(open(os.path.join(SERVER, "app.py"), encoding="utf-8").read())
    want = {"SUSPICIOUS_TLDS", "SHORTENERS", "PHISH_HINTS", "BRANDS"}
    keep = [n for n in tree.body
            if (isinstance(n, ast.FunctionDef) and n.name == "extract_url_features")
            or (isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") in want)]
    ns = {"re": re, "urlparse": urlparse}
    exec(compile(ast.Module(keep, []), "app.py", "exec"), ns)
    return ns["extract_url_features"]


extract = load_extractor()
FEATURES = list(extract("https://example.com/a").keys())
matrix = lambda urls, names: np.array([[f.get(n, 0) for n in names] for f in map(extract, urls)], dtype=float)

TWO_PART = {"co", "com", "ac", "gov", "org", "net", "edu"}
def domain(url):
    host = (urlparse(url if "://" in url else "http://" + url).netloc or "").lower().split("@")[-1].split(":")[0]
    if re.fullmatch(r"[\d.]+", host):
        return host
    p = host.split(".")
    return ".".join(p[-3:] if len(p) > 2 and p[-2] in TWO_PART and len(p[-1]) == 2 else p[-2:])


def find(name):
    for folder in (DATA, os.path.join(os.path.expanduser("~"), "Downloads")):
        path = os.path.join(folder, name)
        if os.path.exists(path):
            if hashlib.sha256(open(path, "rb").read()).hexdigest() != SHA[name]:
                sys.exit(f"{path} is not the original file (checksum differs)")
            return path
    sys.exit(f"Missing {name}: put it in {DATA} or Downloads")


def scores(model, names, urls, y):
    from sklearn.metrics import roc_auc_score
    p = model.predict_proba(matrix(urls, names))[:, 1]
    hit = p >= 0.5
    return {"links": len(y), "accuracy": round(float((hit == y).mean()) * 100, 1),
            "phishing_caught": round(float(hit[y == 1].mean()) * 100, 1),
            "safe_wrongly_flagged": round(float(hit[y == 0].mean()) * 100, 1),
            "auc": round(float(roc_auc_score(y, p)), 3)}


def safe_scores(model, names):
    p = model.predict_proba(matrix(SAFE, names))[:, 1]
    return {"links": len(SAFE), "flagged_50_or_more": int((p >= 0.5).sum()), "over_40": int((p > 0.4).sum()),
            "average_score": round(float(p.mean()) * 100, 1)}


def main():
    old = pickle.load(open(os.path.join(SERVER, "url_classifier.pkl"), "rb"))
    old_names = list(pickle.load(open(os.path.join(SERVER, "url_features.pkl"), "rb")))
    old.n_jobs = 2
    if "--baseline" in sys.argv:
        print("current model on well-known safe links:", safe_scores(old, old_names)); return

    import pandas as pd
    from sklearn.ensemble import RandomForestClassifier
    from sklearn.model_selection import GroupShuffleSplit
    b = pd.read_csv(find("dataset_B_05_2020.csv")).drop_duplicates("url")
    b["y"] = (b["status"].str.lower() == "phishing").astype(int)
    b["d"] = b["url"].map(domain)
    b = b[~b["d"].isin({domain(u) for u in SAFE})].reset_index(drop=True)
    # whole domains are kept on one side, so the test links come from sites never seen in training
    tr, te = next(GroupShuffleSplit(1, test_size=0.25, random_state=7).split(b, groups=b["d"]))
    new = RandomForestClassifier(400, min_samples_leaf=2, max_features="sqrt", n_jobs=2, random_state=7)
    new.fit(matrix(b["url"][tr], FEATURES), b["y"][tr])

    lp = pd.read_csv(find("url_features_extracted1.csv"))
    lp = lp.dropna(subset=["URL"]).drop_duplicates("URL")
    label = next(c for c in lp.columns if c.lower() in ("classlabel", "label", "class"))
    lp = lp.dropna(subset=[label])               # one row has no label
    lp["y"] = 1 - lp[label].astype(int)          # LegitPhish: 0 = phishing, 1 = legitimate
    lp = lp[~lp["URL"].map(domain).isin(set(b["d"]))]
    lp = lp.sample(min(20000, len(lp)), random_state=7)

    report = {"train_links": len(tr), "features": len(FEATURES)}
    for key, m, n in (("old", old, old_names), ("new", new, FEATURES)):
        report[key] = {"unseen_sites": scores(m, n, b["url"][te], b["y"][te].to_numpy()),
                       "legitphish_extra": scores(m, n, lp["URL"], lp["y"].to_numpy()),
                       "well_known_safe": safe_scores(m, n)}
    report["note"] = "The old model may have seen some 'unseen_sites' links in its own training, which favours it."
    print(json.dumps(report, indent=1))
    os.makedirs(DATA, exist_ok=True)
    pickle.dump(new, open(os.path.join(DATA, "candidate_classifier.pkl"), "wb"))
    pickle.dump(FEATURES, open(os.path.join(DATA, "candidate_features.pkl"), "wb"))
    json.dump(report, open(os.path.join(DATA, "report.json"), "w"), indent=1)


if __name__ == "__main__":
    main()
