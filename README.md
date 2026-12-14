# Coca and violence against civilians in Colombia, 1960–2024

An interactive dashboard of coca cultivation and killings of civilians in Colombia, by municipality, by year and by perpetrator. Perpetrators include guerrillas, paramilitaries, successor groups and state forces. It has:

- a map that shows coca, deaths, or both on a two-colour scale
- a timeline from 1960 to 2024, divided into historical periods
- a scatter plot and five regression models of deaths on coca
- a comparison of four violence sources
- a Methods tab

**All data here is simulated.** The figures are shaped like the real sources (UNODC/SIMCI, UCDP GED, the CNMH Observatorio, ACLED and Indepaz), but none are real. Don't cite them.

## Files

| File | What it is |
|---|---|
| `index.html` | The page: layout, styles and the Methods text |
| `app.js` | Calculations (headline figures, regressions) and charts |
| `runtime.js` | A small runtime that loads the CSVs, runs the calculations and redraws on every change |
| `data/municipalities.csv` | 1,122 simulated municipalities: id, name, department, location, main perpetrator |
| `data/coca.csv` | Coca hectares by municipality and year, 1999–2023, rows only where coca is present |
| `data/violence.csv` | Civilian deaths by municipality, year, source and perpetrator |

To use real data, replace the three CSVs with files that have the same columns.

## Running it locally

It's a static site with no build step. Browsers won't load the CSVs from `file://`, so serve the folder:

```
python3 -m http.server 8000
```

Then open http://localhost:8000. Charts use [d3](https://d3js.org), loaded from jsDelivr.
