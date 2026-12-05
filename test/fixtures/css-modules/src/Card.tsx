import styles from "./Card.module.css";

export interface CardProps {
  title: string;
}

export function Card({ title }: CardProps) {
  return (
    <div className={styles.card}>
      <div className={styles.cardHeader}>
        <h2 className={styles.title}>{title}</h2>
      </div>
      <p className={styles["card-header"]}>{styles.missing}</p>
    </div>
  );
}
