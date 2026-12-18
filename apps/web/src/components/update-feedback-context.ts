import { createContext, useContext } from "react";

export const UpdateFeedbackContext = createContext(false);
export const useUpdateFeedback = () => useContext(UpdateFeedbackContext);
