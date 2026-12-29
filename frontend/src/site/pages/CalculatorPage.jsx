import { useMemo } from "react";
import { detectCountry } from "../lib/country";
import { useMeta } from "../lib/meta";
import { Nav } from "../components/Nav";
import { Calculator } from "../components/Calculator";
import { Footer } from "../components/Sections";

export default function CalculatorPage() {
  useMeta({ title: "Lead loss calculator: what slow replies cost · SalesMars", description: "Enter your monthly leads, deal value, close rate and reply time to estimate the revenue lost when leads wait over 5 minutes.", path: "/calculator" });
  const country = useMemo(detectCountry, []);
  return (<>
      <Nav />
      <main>
        <Calculator country={country} headingLevel={1}/>
      </main>
      <Footer />
    </>);
}
