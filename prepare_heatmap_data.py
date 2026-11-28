import pandas as pd

# 1. Load the original dataset
df = pd.read_csv("data/ai_job_impact.csv")
print(df.shape, "rows x columns;", df.isna().sum().sum(), "missing values")

# 2. Build one number per worker for each measure we want to explore
df["salary_change"] = (df["Salary_After_AI"] - df["Salary_Before_AI"]) / df["Salary_Before_AI"] * 100
df["affected"] = df["Job_Status"].isin(["Modified", "Replaced"]) * 100   # 100 = job modified or replaced

measures = {
    "productivity": "Productivity_Change_%",
    "salary": "salary_change",
    "affected": "affected",
    "satisfaction": "Job_Satisfaction",
}

# 3. Three ways to group the workers (the columns of the heatmap)
dimensions = {
    "education": "Education_Level",
    "adoption": "AI_Adoption_Level",
    "risk": "Automation_Risk",
}

# 4. For every measure x grouping x industry x group: average, spread and number of workers
tables = []
for m_name, m_col in measures.items():
    for d_name, d_col in dimensions.items():
        t = (df.groupby(["Industry", d_col])[m_col]
               .agg(value="mean", sd="std", n="count")
               .round({"value": 2, "sd": 2})
               .reset_index()
               .rename(columns={"Industry": "industry", d_col: "group"}))
        t.insert(0, "dimension", d_name)
        t.insert(0, "metric", m_name)
        tables.append(t)

out = pd.concat(tables, ignore_index=True)
out.to_csv("data/heatmap_explorer.csv", index=False)
print(out.shape)
print(out.head())
