import { createInterlinkSocket } from "./socketConfig";

export const getMeetingSocket = () => {
    return createInterlinkSocket({ forceNew: true });
};
