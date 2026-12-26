/** 空白で区切った語の途中では折らない（「4種セ／ット」にしない）。語が欄より長い時だけ、中で同じくらいの長さに折る */
export default function Words({ children }: { children: string }) {
  return children.split(" ").map((word, i) => (
    <span key={i}>
      {i > 0 && " "}
      <span className="inline-block max-w-full text-balance">{word}</span>
    </span>
  ));
}
