/** State codes used in the ITR (PartA_GEN1 Address.StateCode). */
export const ITR_STATE_CODES: Record<string, string> = {
  "Andaman and Nicobar Islands": "01",
  "Andhra Pradesh": "02",
  "Arunachal Pradesh": "03",
  Assam: "04",
  Bihar: "05",
  Chandigarh: "06",
  "Dadra and Nagar Haveli": "07",
  "Daman and Diu": "08",
  Delhi: "09",
  Goa: "10",
  Gujarat: "11",
  Haryana: "12",
  "Himachal Pradesh": "13",
  "Jammu and Kashmir": "14",
  Karnataka: "15",
  Kerala: "16",
  Lakshadweep: "17",
  "Madhya Pradesh": "18",
  Maharashtra: "19",
  Manipur: "20",
  Meghalaya: "21",
  Mizoram: "22",
  Nagaland: "23",
  Odisha: "24",
  Puducherry: "25",
  Punjab: "26",
  Rajasthan: "27",
  Sikkim: "28",
  "Tamil Nadu": "29",
  Tripura: "30",
  "Uttar Pradesh": "31",
  "West Bengal": "32",
  Chhattisgarh: "33",
  Uttarakhand: "34",
  Jharkhand: "35",
  Telangana: "36",
  Ladakh: "37",
};
export const itrStateCode = (name: string) =>
  ITR_STATE_CODES[name] ??
  ITR_STATE_CODES[
    Object.keys(ITR_STATE_CODES).find(
      (k) => k.toLowerCase() === name.trim().toLowerCase(),
    ) ?? ""
  ] ??
  "";
