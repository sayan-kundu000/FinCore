from generator import ALL_TOPICS

bad = []
for ti, t in enumerate(ALL_TOPICS, 1):
    for pi, p in enumerate(t["paragraphs"], 1):
        dots = p.count(".")
        q = p.count("?") + p.count("!")
        if dots != 17 or q > 0:
            bad.append((ti, pi, dots, q))
            for tok in p.split(" "):
                if ("." in tok and not tok.endswith(".")) or "?" in tok or "!" in tok or tok.count(".") > 1:
                    print(f"T{ti:02d} P{pi} TOKEN: {tok}")
            if dots + q != 17:
                print(f"T{ti:02d} P{pi} TOTAL={dots+q}")
print(f"Non-compliant paragraphs: {len(bad)}")
