import { suiteUrl } from "../lib/plan";
import { formatRun, testLabel, type SuiteNode } from "../lib/volume";

function TreeItem({
    node,
    depth,
    runsKnown,
    selectedId,
    onSelect,
}: {
    node: SuiteNode;
    depth: number;
    runsKnown: boolean;
    selectedId: number | null;
    onSelect: (id: number) => void;
}) {
    const run = formatRun(node.outcome, node.lastRunAt, runsKnown);
    return (
        <li>
            <div
                className={node.id === selectedId ? "tree-row selected" : "tree-row"}
                style={{ paddingLeft: depth * 18 }}>
                <button type="button" className="row-button" aria-pressed={node.id === selectedId} onClick={() => onSelect(node.id)}>
                    <span className="rel-num">{node.title}</span>
                </button>
                <span className="count">
                    <a href={suiteUrl(node.id)} target="_blank" rel="noreferrer">
                        Open
                    </a>
                    {" · "}
                    {testLabel(node.totalCases)}
                    {" · "}
                    <span className={run.className}>{run.text}</span>
                </span>
            </div>
            {node.children.length > 0 ? (
                <ul>
                    {node.children.map((child) => (
                        <TreeItem
                            key={child.id}
                            node={child}
                            depth={depth + 1}
                            runsKnown={runsKnown}
                            selectedId={selectedId}
                            onSelect={onSelect}
                        />
                    ))}
                </ul>
            ) : null}
        </li>
    );
}

export function SuiteTree({
    node,
    runsKnown,
    selectedId,
    onSelect,
}: {
    node: SuiteNode;
    runsKnown: boolean;
    selectedId: number | null;
    onSelect: (id: number) => void;
}) {
    if (!node.children.length) {
        return <p className="note">{testLabel(node.directCases)} sit directly in this suite.</p>;
    }

    return (
        <div className="tree-wrap">
            {node.directCases > 0 ? (
                <p className="note">{testLabel(node.directCases)} sit directly in this suite, as well as the folders below.</p>
            ) : null}
            <ul className="tree">
                {node.children.map((child) => (
                    <TreeItem
                        key={child.id}
                        node={child}
                        depth={0}
                        runsKnown={runsKnown}
                        selectedId={selectedId}
                        onSelect={onSelect}
                    />
                ))}
            </ul>
        </div>
    );
}
