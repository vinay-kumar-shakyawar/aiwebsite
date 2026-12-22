// Company details used in the footer, About, Contact and legal pages. Source: arevei.com/contact and arevei.com/team, checked 22 December 2026.
export const COMPANY = {
    brand: "SalesMars",
    legalName: "Shakyawar Mediatech LLP",
    tradeName: "Arevei",
    registeredAddress: "Shop No 2, 72/A New Patel Nagar, Konch Jalaun Bypass, Orai, Uttar Pradesh, India",
    operationalAddress: "7th Avenue, Gaur City 1, Greater Noida West, Uttar Pradesh 201318, India",
    postalCode: "201318",
    email: "support@arevei.com",
    phone: "+91 120 4534 296",
    salesPhone: "+91 962 5440 855",
    salesEmail: "marketing@arevei.com",
    generalEmail: "admin@arevei.com",
    meetingUrl: "https://www.arevei.com/meet",
    registration: "",
    jurisdiction: "India",
    updated: "8 December 2026",
    parentUrl: "https://arevei.com",
    // Official public profiles, full https addresses (LinkedIn page, Product Hunt, G2, Capterra, Crunchbase, X, YouTube).
    // Add each one once it exists; they go into the structured data as sameAs so search engines and AI link them to SalesMars.
    profiles: [],
    // Arevei's own profiles (the company that makes SalesMars), for the parent organisation in the structured data.
    parentProfiles: ["https://www.linkedin.com/company/areveiofficial/", "https://twitter.com/areveiofficial", "https://www.facebook.com/TheAreVei/"],
};

// The people behind SalesMars, as listed on arevei.com/team (photos from there too, cropped to 400 px). linkedin is empty where arevei.com shows none.
export const TEAM = [
    { name: "Vinay Kumar Shakyawar", photo: "/site/team/vinay-kumar-shakyawar.webp", role: "Founder & CEO", about: "Leads growth strategy, client direction and the AI-powered marketing vision.", linkedin: "https://www.linkedin.com/in/vinaykumarshakyawar/" },
    { name: "Bishwa Vijay", photo: "/site/team/bishwa-vijay.webp", role: "CTO", about: "Leads technology planning, platform architecture and technical delivery.", linkedin: "" },
    { name: "Rishabh Katiyar", photo: "/site/team/rishabh-katiyar.webp", role: "Full Stack Engineer", about: "Builds the SalesMars app, its integrations and the website.", linkedin: "https://www.linkedin.com/in/rishabh-katiyar-79593a218/" },
    { name: "Varun Pandey", photo: "/site/team/varun-pandey.webp", role: "Brand Manager", about: "Manages brand direction, messaging and content.", linkedin: "https://www.linkedin.com/in/varun-pandey-109514274/" },
    { name: "Karthik Shakya", photo: "/site/team/karthik-shakya.webp", role: "Web Developer", about: "Builds website and interface features.", linkedin: "https://www.linkedin.com/in/karthik-shakyawar-8a0b35243/" },
];
