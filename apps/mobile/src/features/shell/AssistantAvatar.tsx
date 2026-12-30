import { Image, type ImageSourcePropType } from "react-native";
import { DEFAULT_ASSISTANT_AVATAR, type AssistantAvatarId } from "../../../../../shared/assistants";

const sources: Record<AssistantAvatarId, ImageSourcePropType> = {
  "owl-01": require("../../../assets/assistant-avatars/owl-01.jpg"),
  "owl-02": require("../../../assets/assistant-avatars/owl-02.jpg"),
  "owl-03": require("../../../assets/assistant-avatars/owl-03.jpg"),
  "owl-04": require("../../../assets/assistant-avatars/owl-04.jpg"),
  "owl-05": require("../../../assets/assistant-avatars/owl-05.jpg"),
  "owl-06": require("../../../assets/assistant-avatars/owl-06.jpg"),
  "owl-07": require("../../../assets/assistant-avatars/owl-07.jpg"),
  "owl-08": require("../../../assets/assistant-avatars/owl-08.jpg"),
  "owl-09": require("../../../assets/assistant-avatars/owl-09.jpg"),
  "owl-10": require("../../../assets/assistant-avatars/owl-10.jpg"),
  "owl-11": require("../../../assets/assistant-avatars/owl-11.jpg"),
  "owl-12": require("../../../assets/assistant-avatars/owl-12.jpg"),
};

export function AssistantAvatar({ avatarId, size }: { avatarId?: AssistantAvatarId; size: number }) {
  return <Image source={sources[avatarId ?? DEFAULT_ASSISTANT_AVATAR] ?? sources[DEFAULT_ASSISTANT_AVATAR]}
    resizeMode="cover" accessible={false}
    style={{ width: size, height: size, borderRadius: size / 2 }} />;
}
