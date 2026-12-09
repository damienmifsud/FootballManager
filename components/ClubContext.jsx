"use client";
import { createContext, useContext } from "react";

// The club the pages around the dashboard are drawn for (app/layout.jsx: a
// club's own address, else the club_theme cookie, lib/clubTheme.js), as
// { key, name, crest }. null: the app's own, Olympic FC.
const ClubContext = createContext(null);

export function ClubProvider({ club, children }) {
  return <ClubContext.Provider value={club || null}>{children}</ClubContext.Provider>;
}

export const useClub = () => useContext(ClubContext);
